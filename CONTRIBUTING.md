# Contributing to the ngrok Documentation

Thank you for your interest in contributing to the ngrok documentation.
The docs team welcomes contributions from the community and is grateful for your help in making the docs better.

All contributors must follow the [code of conduct](CODE_OF_CONDUCT.md).

## Getting started

Fork the repository on GitHub and clone your fork locally, or create a branch if you have write access.
Follow the [README](README.md) to set up your local environment.

The site is built with [Mintlify](https://mintlify.com/docs/), and every page is an `.mdx` file.
The README covers how file paths map to URLs, how to add pages to the sidebar in `docs.json`, how to add redirects, and which files are generated and shouldn't be edited by hand.

## Making changes

Follow the [style guide](https://ngrok.com/docs/style-guide) when you write or edit docs.
If you're unsure which file to edit, search the repository for text from the page.

Before you open a pull request, run `pnpm run dev` and check your changes at `http://localhost:3333/`.
Run `pnpm run test-links` to catch broken links.

When you add a page, add it to the navigation in `docs.json`.
When you delete or move a page, add a redirect from its old path in `docs.json`.
CI fails a PR that skips either step.

### Error pages

The pages in `errors/` are generated from data in the ngrok monorepo, so don't edit them directly.
To change the explanation on an error page, edit its file in `custom/errors/` and run `pnpm run generate-error-pages`.

## Pull request process

1. **Open your PR as a draft.**
   CI checks, including Vale linting, link checks, and Traffic Policy validation, run on drafts, so you can fix any failures before anyone reviews.
   Mintlify also builds a preview deployment you can use to check your changes.
1. **Mark the PR ready for review when you're done writing.**
   When you do, the style guide bot edits the changed pages to follow the style guide and pushes an "Apply style guide" commit to your branch.
   Pull or rebase onto that commit before you push anything else.
   The bot runs only when you mark the PR ready, not on commits you push afterward.
   Finish your writing and revisions before you mark the PR ready, so the bot styles your final changes.
   To run the bot again, convert the PR back to a draft, then mark it ready for review again.
   The bot doesn't run on PRs from forks.
1. **Wait for review.**
   Marking the PR ready for review also requests reviews from the docs maintainers listed in [`CODEOWNERS`](.github/CODEOWNERS).
   They may suggest changes or make additional edits to your PR so that it meets the docs standards.
1. **Merge.**
   Once a maintainer approves the PR and all checks pass, you're free to merge it into `main` at any time.
   Merged changes deploy to the live docs automatically.
   If you opened the PR from a fork, a maintainer merges it for you.

## Tracking calls to action

PostHog autocapture records clicks on the docs, but Mintlify doesn't expose its PostHog client, so pages can't call `posthog.capture()`.
To make a call to action (CTA) countable, such as a prompt box, an MCP or skills link, or a copy-for-agent button, tag it with `data-ph-capture-attribute-*` attributes.
PostHog adds each one to the click's `$autocapture` event as a property.
An attribute on a wrapper element applies to every click inside it.

- `data-ph-capture-attribute-docs-cta`: what the CTA is, such as `prompt-copy` or `agent-setup-prompt-copy`.
  Put it on the button, or on a `<div>` around a Mintlify component you can't add attributes to, such as `<Prompt>`.
- `data-ph-capture-attribute-docs-cta-placement`: where the CTA sits, such as `quickstart-next-step`.
  Put it on a `<div>` around the section.
- `data-ph-capture-attribute-docs-cta-prompt`: the full text of the prompt a copy button copies.
  `PromptList` sets it on each button, so you don't need to add it yourself.

The page comes from the event's `$current_url`.
Mintlify tabs need no attribute: their autocapture events include the tab's `id`, which Mintlify builds from the tab title.

## Support

This repository is for the ngrok documentation only.
To report a problem with the docs, open a [GitHub issue](https://github.com/ngrok/ngrok-docs/issues).
For help with ngrok itself, visit [ngrok support](https://ngrok.com/support).
