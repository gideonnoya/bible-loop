This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Audio storage

Netlify reserves environment variable names that start with `AWS_`. The app reads these names instead:

- `MY_AWS_REGION` (was `AWS_REGION`)
- `MY_AWS_ENDPOINT_URL_S3` (was `AWS_ENDPOINT_URL_S3`)
- `MY_AWS_ACCESS_KEY_ID` (was `AWS_ACCESS_KEY_ID`)
- `MY_AWS_SECRET_ACCESS_KEY` (was `AWS_SECRET_ACCESS_KEY`)

Copy `.env.example` and fill in the same values under the new names. Do not commit those values.

`MY_AWS_REGION` is a region name. Netlify's secrets scan stays on, and that name is omitted because the same short string already appears in the AWS SDK and in Netlify's regional blob store. The access key and secret are still scanned, and they are read only from server code.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
