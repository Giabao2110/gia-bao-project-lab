# Gia Bao Project Lab

Independent, browser-only interactive demos for Lê Ngô Gia Bảo’s portfolio. All new playgrounds use synthetic data. No API keys, company/customer source, private endpoints, payment processing or live cloud/LLM calls are included.

## Modules

- `bubobot/`: an independently reconstructed agent-workflow and canary/rollback playground. It is not Bubobot company software, infrastructure or production evidence.
- `freelance/`: two independent concepts illustrating ticket/cart/mock-payment UI and local metadata consistency checks associated with the work areas recorded in a CV. These are not the original 1927 Show or Chuyen Sai Gon websites, and do not establish historical performance or client outcomes.
- `cybersentinel/`: a small independent JavaScript heuristic triage playground with mock notification failure/recovery. It is not the Python implementation, a model-accuracy benchmark or a production security tool. Use synthetic examples only.
- BidHub links to the existing team staging demo at https://bidhub.duckdns.org/ . The BidHub application is not copied into this repository.

## Run locally

From this directory: `python -m http.server 4188 --bind 127.0.0.1`, then open http://127.0.0.1:4188/ . No install or build step is required. Open each module through the portal; ES modules need HTTP rather than file URLs.

## Boundaries

State stays in the browser and resets on reload. Workflow timings, canary versions and notification/payment outcomes are simulations. Metadata rules check the displayed fixture, not actual SEO ranking or historical PageSpeed. No real credentials, account details, purchases or customer data should be entered.
