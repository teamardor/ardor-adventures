# Contact form (AWS, us-west-2)

`ArdorContactForm` (Lambda, Python 3.13) behind `POST /contact` on the HTTP API `u6vbjhwx96` (same API as the photo service). It emails the Ardor inbox through Amazon SES; the inbox address is only in the function's environment variables, never in the website.

| Setting | Value |
|---|---|
| Role | `ArdorContactFormRole` (SES SendEmail for ardoradventures.com + its logs only) |
| `CONTACT_TO` | the info@ inbox |
| `CONTACT_FROM` | `Ardor Adventures website <no-reply@ardoradventures.com>` |
| `ALLOWED_ORIGINS` | https://ardoradventures.com, https://www.ardoradventures.com, https://staging.ardoradventures.com, http://127.0.0.1:8080 |

Spam protection: hidden trap field (silently ignored), minimum 3 s on the page, length limits, only the allowed websites. Reply-To is the visitor's address.

Deploy changes: publish a version first (rollback point), then `aws lambda update-function-code --function-name ArdorContactForm --zip-file fileb://contact.zip --region us-west-2`.
