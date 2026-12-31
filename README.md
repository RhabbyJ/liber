# LiberDoor

A private directory of real-estate buyers in Los Angeles County. Sellers search what
buyers want, check the fit, and invite them to a private property.

Live: https://liber-one.vercel.app. A push to `main` deploys it.

## Run it

You need Node 24 and Docker Desktop, running.

```bash
npm ci
npm run dev
```

That opens http://localhost:3004 with its own database and made-up people (logins in
`scripts/local/people.mjs`). Nothing there reaches production.

## Check it

```bash
npm run check             # lint, types, tests, security checks
npm run check -- build    # the same, plus the production build
npm run journey           # a buyer and a seller go through the whole product
```

## Read more

- `AGENTS.md`: how to work in this repository
- `docs/PRODUCT.md`, `docs/DESIGN.md`, `docs/SECURITY.md`: what we work by
- `docs/README.md`: the details, one note per area
