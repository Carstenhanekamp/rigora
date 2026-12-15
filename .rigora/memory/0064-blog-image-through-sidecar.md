# 0064 The Blog screen's featured image comes through the sidecar

Date: 2026-12-15

## Choice
The thumbnail of a post's featured image (plan 0042) is fetched by the sidecar, with the Blog screen's Payload login, only from the same address as that Payload (the dev server on localhost), only as PNG, JPEG, GIF, WebP or AVIF up to 3 MB, and handed to the screen as a `data:` URL. The app's CSP (`img-src 'self' data:`) stays as it is. An image on another host (cloud storage, a CDN) gets no thumbnail.

The alt text lives on the media doc, which has no drafts and is shared by every post that uses the image, so it is saved on its own click (*Alt-tekst opslaan*) with the media doc's own `updatedAt` check, not with the post's *Opslaan als concept*.

## Options
- Widen the CSP to `img-src http://localhost:*`: one line, but any page on any local port could then be loaded as an image in the app, and media that needs a login would not show.
- Fetch in the sidecar (chosen): the same trust rules as every other Payload call (decision 0036), with the login.
- Save the alt text with the post: one click, but a draft save of the post would change a live media doc without saying so.
