# HireAI preview

`/hireai/` is a static page. It has no build step and no server code on GitHub Pages.

## Forms

- The "Hire" request form on this page and the email updates form on the home page use Netlify Forms when the site runs on Netlify. Netlify stores each submission and shows it under Forms in the site dashboard.
- GitHub Pages cannot store form posts. On that host the pages ask the visitor to send the request by email to `kenvirtualagent@gmail.com`.

## Luna chat

- The browser tries `/.netlify/functions/ask-luna` first. That function forwards to the `LUNA_WEBHOOK_URL` webhook. Set `LUNA_WEBHOOK_URL` in Netlify to the active n8n webhook URL.
- If the function is not available (GitHub Pages), the browser tries the `agent/luna` n8n webhook directly. That only works when the n8n workflow is active and allows requests from the site's origin.
- Other agents post directly to the `agent-chat` webhook.
- The `#demo` hash on this page opens the Luna demo chat without a hire request.

## Hosting

The domain currently serves from GitHub Pages, which cannot run Netlify Functions or store form posts. To get automatic sign-ups and the chat relay, deploy this repository to Netlify and point `kenagent.xyz` at the Netlify site.
