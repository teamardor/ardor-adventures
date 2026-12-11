"""Live start lists from RunSignup or RACE|RESULT (Lambda, Python 3.13, us-west-2).

Every 5 minutes (EventBridge rule ArdorStartListEvery5Min) this reads each race in sources.json from the
RunSignup API and writes a public summary to data/live/<slug>/start-list.json in the site buckets.

Only public fields leave this function: first and last name (runners under 18: last initial only),
city, state, distance and team, plus totals. No ages, birthdays, emails, phones or street addresses.

Secrets come from SSM Parameter Store (SecureString), never from the code or the website:
  /ardor/runsignup/api-reg, /ardor/runsignup/api-reg-secret   API caller registration
  <keyParam>-key, <keyParam>-secret                            a RunSignup race's own API key (one per race)
  /ardor/raceresult/<eventId>                                  a RACE|RESULT Simple API list key (source "raceresult")

Run by hand with a test event {"dry": true} to log the summary without writing it.
"""
import json
import math
import os
import re
import statistics
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import boto3

API = os.environ.get('RSU_API', 'https://api.runsignup.com')
BUCKETS = [b for b in os.environ.get('BUCKETS', 'ardoradventures-site,ardoradventures-staging').split(',') if b]
PACIFIC = ZoneInfo('America/Los_Angeles')
NEWPORT = (44.6368, -124.0535)
SOURCES = json.load(open(os.path.join(os.path.dirname(__file__), 'sources.json')))
LINCOLN_COUNTY = {'newport', 'south beach', 'lincoln city', 'toledo', 'waldport', 'depoe bay', 'seal rock', 'siletz',
                  'otis', 'yachats', 'gleneden beach', 'otter rock', 'neotsu', 'rose lodge', 'tidewater', 'eddyville', 'logsden'}
# approximate population centers, for "coming the farthest"
STATES = {
    'AL': ('Alabama', 32.8, -86.8), 'AK': ('Alaska', 61.2, -149.9), 'AZ': ('Arizona', 33.7, -111.9), 'AR': ('Arkansas', 34.9, -92.4),
    'CA': ('California', 36.2, -119.7), 'CO': ('Colorado', 39.6, -105.0), 'CT': ('Connecticut', 41.6, -72.7), 'DE': ('Delaware', 39.2, -75.5),
    'DC': ('Washington, D.C.', 38.9, -77.0), 'FL': ('Florida', 27.8, -81.7), 'GA': ('Georgia', 33.4, -84.0), 'HI': ('Hawaii', 21.3, -157.8),
    'ID': ('Idaho', 43.6, -116.2), 'IL': ('Illinois', 41.3, -88.0), 'IN': ('Indiana', 39.8, -86.3), 'IA': ('Iowa', 41.9, -93.1),
    'KS': ('Kansas', 38.5, -97.0), 'KY': ('Kentucky', 37.8, -85.0), 'LA': ('Louisiana', 30.6, -91.5), 'ME': ('Maine', 44.3, -69.8),
    'MD': ('Maryland', 39.1, -76.8), 'MA': ('Massachusetts', 42.3, -71.4), 'MI': ('Michigan', 42.8, -84.5), 'MN': ('Minnesota', 45.0, -93.5),
    'MS': ('Mississippi', 32.4, -89.7), 'MO': ('Missouri', 38.4, -92.2), 'MT': ('Montana', 46.6, -110.0), 'NE': ('Nebraska', 41.0, -97.0),
    'NV': ('Nevada', 36.6, -115.6), 'NH': ('New Hampshire', 43.1, -71.5), 'NJ': ('New Jersey', 40.4, -74.4), 'NM': ('New Mexico', 35.0, -106.4),
    'NY': ('New York', 41.5, -74.6), 'NC': ('North Carolina', 35.6, -79.4), 'ND': ('North Dakota', 47.4, -99.3), 'OH': ('Ohio', 40.5, -82.7),
    'OK': ('Oklahoma', 35.6, -96.9), 'OR': ('Oregon', 44.6, -122.6), 'PA': ('Pennsylvania', 40.5, -77.0), 'RI': ('Rhode Island', 41.7, -71.5),
    'SC': ('South Carolina', 34.0, -81.0), 'SD': ('South Dakota', 44.0, -99.0), 'TN': ('Tennessee', 35.8, -86.4), 'TX': ('Texas', 31.0, -97.5),
    'UT': ('Utah', 40.5, -111.9), 'VT': ('Vermont', 44.1, -72.7), 'VA': ('Virginia', 38.0, -77.8), 'WA': ('Washington', 47.4, -121.6),
    'WV': ('West Virginia', 38.6, -80.6), 'WI': ('Wisconsin', 43.7, -89.0), 'WY': ('Wyoming', 42.8, -107.2),
}

ssm = boto3.client('ssm')
s3 = boto3.client('s3')
_params = {}


def param(name):
    if name not in _params:
        _params[name] = ssm.get_parameter(Name=name, WithDecryption=True)['Parameter']['Value']
    return _params[name]


def rsu(path, query, key=None):
    """GET one RunSignup endpoint. Calls are made one at a time (RunSignup allows 2 at once)."""
    q = {'format': 'json', 'rsu_api_reg': param('/ardor/runsignup/api-reg'), **query}
    if key:
        q.update(api_key=param(key + '-key'), api_secret=param(key + '-secret'))
    req = urllib.request.Request(f'{API}/Rest/{path}?{urllib.parse.urlencode(q)}',
                                 headers={'X-RSU-API-REG-SECRET': param('/ardor/runsignup/api-reg-secret'), 'User-Agent': 'ArdorStartList/1.0'})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    if isinstance(data, dict) and data.get('error'):
        raise RuntimeError(f"RunSignup {path}: {data['error']}")
    return data


def participants(src, event_id):
    rows, page = [], 1
    while True:
        data = rsu(f"race/{src['raceId']}/participants", {'event_id': event_id, 'results_per_page': 500, 'page': page}, src['keyParam'])
        got = (data[0].get('participants') if data else None) or []
        rows += got
        if len(got) < 500:
            return rows
        page += 1


def reg_time(p):
    try:
        return datetime.strptime(p['registration_date'], '%m/%d/%Y %H:%M').replace(tzinfo=PACIFIC)
    except (KeyError, ValueError):
        return None


def nice(s):
    s = re.sub(r'\s+', ' ', (s or '').strip())
    if s and (s.isupper() or s.islower()):
        s = s.title()
    return re.sub(r"\b(Mc)([a-z])", lambda m: m.group(1) + m.group(2).upper(), s)  # Mcminnville -> McMinnville


def miles(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 3959 * 2 * math.asin(math.sqrt(h))


def events_for(src, race_date):
    """RunSignup event ids for our races on race_date, matched by name."""
    race = rsu(f"race/{src['raceId']}", {'include_event_days': 'T'})['race']
    want = f'{int(race_date[5:7])}/{int(race_date[8:10])}/{race_date[:4]}'  # RunSignup writes 1/2/2027
    out = {}
    for e in race['events']:
        if not e['start_time'].startswith(want + ' '):
            continue
        # first match wins, so list longer names first ("halfmarathonwalk" before "half")
        r = next((r for r in src['races'] if r['match'] in e['name'].lower().replace(' ', '')), None)
        if r:
            out.setdefault(r['id'], e['event_id'])
    return out


def race_index(src, name):
    n = (name or '').lower().replace(' ', '')
    return next((i for i, r in enumerate(src['races']) if r['match'] in n), None)


# Each source returns (people, last year's people or None). A person is a dict:
# race (index into src['races']), first, last, city, state, country, gender, age, team, reg (datetime or None)
def load_runsignup(src):
    def person(i, p):
        u, a = p['user'], p['user'].get('address') or {}
        return {'race': i, 'first': u.get('first_name'), 'last': u.get('last_name'), 'city': a.get('city'), 'state': a.get('state'),
                'country': a.get('country_code') or 'US', 'gender': u.get('gender'), 'age': p.get('age'), 'team': p.get('team_name'), 'reg': reg_time(p)}
    this_year = events_for(src, src['date'])
    people = [person(i, p) for i, r in enumerate(src['races']) if r['id'] in this_year for p in participants(src, this_year[r['id']])]
    prev = None
    if src.get('lastYearDate'):
        prev = [person(None, p) for eid in events_for(src, src['lastYearDate']).values() for p in participants(src, eid)]
    return people, prev


def load_raceresult(src):
    """A RACE|RESULT Simple API list (for races registered elsewhere, e.g. UltraSignup, imported into RR14).
    List fields: Bib, FirstName, Lastname, City, State, Race, Gender, Age, Club, Created."""
    url = f"https://api.raceresult.com/{src['rrEvent']}/{param(src['keyParam'])}"
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'ArdorStartList/1.0'}), timeout=20) as r:
        rows = json.load(r)
    people = []
    for p in rows:
        i = race_index(src, p.get('Race') or p.get('Contest'))
        if i is None:
            continue
        try:
            reg = datetime.fromisoformat(p.get('Created') or '')
        except ValueError:
            reg = None
        people.append({'race': i, 'first': p.get('FirstName'), 'last': p.get('Lastname') or p.get('LastName'), 'city': p.get('City'),
                       'state': p.get('State'), 'country': p.get('Country') or 'US', 'gender': p.get('Gender'), 'age': p.get('Age'),
                       'team': p.get('Club'), 'reg': reg})
    return people, None


LOADERS = {'runsignup': load_runsignup, 'raceresult': load_raceresult}


def summarize(src):
    now = datetime.now(PACIFIC)
    people, prev = LOADERS[src.get('source', 'runsignup')](src)

    # last year at the same number of days before the race
    last_same = last_final = None
    if prev:
        days_out = (date.fromisoformat(src['date']) - now.date()).days
        cutoff = datetime.combine(date.fromisoformat(src['lastYearDate']) - timedelta(days=days_out), datetime.max.time(), PACIFIC)
        last_final = len(prev)
        last_same = sum(1 for p in prev if (p['reg'] or now) <= cutoff)

    age = lambda p: int(p['age']) if str(p.get('age') or '').isdigit() and int(p['age']) > 0 else None
    ages = sorted(a for a in map(age, people) if a)
    states = Counter(p['state'] for p in people if p['state'] and p['country'] in ('US', 'USA'))
    countries = Counter('US' if p['country'] in ('US', 'USA') else p['country'] for p in people)
    cities = Counter((nice(p['city']), p['state']) for p in people if p['city'])
    dist = {s: miles(NEWPORT, STATES[s][1:]) for s in states if s in STATES and s != 'OR'}
    top = max(dist.values(), default=0)
    far = [STATES[s][0] for s in sorted(dist, key=dist.get, reverse=True) if dist[s] >= top - 25]  # near-ties: show both
    bands = Counter(('Under 20' if a < 20 else '70+' if a >= 70 else f'{a // 10 * 10}s') for a in ages)
    teams = Counter(p['team'] for p in people if p['team'])
    week_ago = now - timedelta(days=7)
    has_dates = any(p['reg'] for p in people)

    runners = []
    for p in people:
        minor = (age(p) or 99) < 18
        last = nice(p['last'])
        runners.append([nice(p['first']), (last[:1] + '.') if minor and last else last, nice(p['city']), p['state'] or '', p['race'], p['team'] or ''])
    runners.sort(key=lambda r: (r[1].lower(), r[0].lower()))

    return {
        'generated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'slug': src['slug'], 'name': src['name'], 'date': src['date'], 'source': src.get('source', 'runsignup'),
        'total': len(people),
        'lastYearSamePoint': last_same, 'lastYearFinal': last_final,
        'last7Days': sum(1 for p in people if p['reg'] and p['reg'] > week_ago) if has_dates else None,
        'races': [{'id': r['id'], 'name': r['name'], 'count': sum(1 for p in people if p['race'] == n)} for n, r in enumerate(src['races'])],
        'stateCount': len(states), 'countryCount': len(countries),
        'states': [[s, STATES.get(s, (s,))[0], n] for s, n in states.most_common()],
        'cities': [[c, s, n] for (c, s), n in cities.most_common(5)],
        'locals': sum(1 for p in people if (p['city'] or '').strip().lower() in LINCOLN_COUNTY and p['state'] == 'OR'),
        'farthest': far,  # state names, farthest first; [] when everyone is from Oregon
        'women': sum(1 for p in people if (p['gender'] or '')[:1].upper() in ('F', 'W')),
        'men': sum(1 for p in people if (p['gender'] or '')[:1].upper() == 'M'),
        'ages': {'min': ages[0], 'max': ages[-1], 'median': int(statistics.median(ages))} if ages else None,
        'ageBands': [[b, bands[b]] for b in ['Under 20', '20s', '30s', '40s', '50s', '60s', '70+'] if bands[b]],
        'teams': [[t, n] for t, n in teams.most_common() if n >= 2],
        'runners': runners,
    }


def hold_back(data, src):
    """Until enough people have signed up, the page shows no list, so the public file holds no details either: just the
    total. Ages and hometowns of one or two runners would point straight at them. The list opens in race week."""
    days_out = (date.fromisoformat(src['date']) - datetime.now(PACIFIC).date()).days
    if data['total'] >= src.get('minShown', 25) or days_out <= 7:
        return data
    empty = {'runners': [], 'teams': [], 'states': [], 'cities': [], 'farthest': [], 'ageBands': [], 'ages': None,
             'women': 0, 'men': 0, 'locals': 0, 'stateCount': 0, 'countryCount': 0}
    return {**data, **empty}


def lambda_handler(event, context):
    done = []
    for src in SOURCES:
        if date.fromisoformat(src['date']) < datetime.now(PACIFIC).date() - timedelta(days=1):
            continue  # race is over: leave the last list as it was
        t = time.time()
        data = hold_back(summarize(src), src)
        body = json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode()
        if not (event or {}).get('dry'):
            for b in BUCKETS:
                s3.put_object(Bucket=b, Key=f"data/live/{src['slug']}/start-list.json", Body=body,
                              ContentType='application/json; charset=utf-8', CacheControl='public, max-age=60')
        print(json.dumps({'slug': src['slug'], 'total': data['total'], 'bytes': len(body), 'seconds': round(time.time() - t, 1)}))
        done.append({'slug': src['slug'], 'total': data['total']})
    return {'ok': True, 'lists': done}
