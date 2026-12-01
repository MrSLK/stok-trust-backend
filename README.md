<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Payments

The authenticated monthly-contribution endpoints are:

- `GET /monthly-contribution/me` returns the current user's contribution activity and payment-proof status.
- `GET /monthly-contribution/stokvel/:stokvelId` returns a stokvel's payments to its active members and indicates whether the caller can review them.
- `POST /monthly-contribution` accepts `multipart/form-data` fields `stokvelId`, `month` (`YYYY-MM`), `amount`, and `proof` (PDF, max 10 MB). The contribution amount must match the stokvel's monthly contribution. The contribution and pending proof are created together; users must be active members of the selected stokvel.
- `PATCH /monthly-contribution/:contributionId/review` accepts `decision: "approve" | "reject"` and an optional approval note. Rejections require a reason. Only an active stokvel administrator other than the payment owner may review a pending proof.
- `GET /cred-score/me` returns or initializes the authenticated user's trust score. Approved proofs count as on-time (+2) when uploaded by the end of their contribution month in South Africa, or late (-2) when uploaded after month-end. Rejections increment `rejectedPayments` without changing the score; missed payments remain an explicit/manual score event (-12).

Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` for proof uploads.

## Stokvel administrators

- `GET /stokvel-membership/me/count` returns the authenticated user's number of distinct active stokvel memberships. Pending or declined invitations and inactive memberships are not counted.
- `PUT /stokvels/:stokvelId/make-user-admin` accepts `{ "userId": "..." }` and promotes an active member. The caller must be an active administrator of that stokvel.
- `POST /stokvels/:stokvelId/invites` accepts an optional `role`. Set it to `"administrator"` to grant administrator status when the invitee accepts. Only an active stokvel administrator can create administrator invites; this supports invitees who do not yet have a platform account or stokvel membership.
- `GET /users/me/invites` returns invitations associated with the authenticated user's email/account, including accepted and declined history. `PUT /stokvels/:code/update-invite` accepts only `"accepted"` or `"declined"` from the matching invitee; either final status cannot be changed.
- `GET /stokvels/:stokvelId/banking` returns approved banking details to active members. Only administrators receive any pending proposal.
- `POST /stokvels/:stokvelId/banking` submits a supported bank, account number, and account type. The account holder is set to the stokvel name and the branch code is set from the selected bank. The submitting administrator cannot approve their own proposal; two other active administrators must approve it before members can see the details. Other administrators are notified by email, without account details included in the message.
- `POST /stokvels/:stokvelId/banking/approve` records an approval from an active administrator other than the proposer.

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
