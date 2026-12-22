# lanyard-pass

Client-side ID card generator and interactive 3D lanyard preview. Renders CR-80 cards to canvas for PNG export, encodes scannable QR codes without external libraries, and simulates a hanging cloth strap in Three.js using Verlet integration. Everything stays in the browser.

## Setup

```bash
git clone https://github.com/yeyyum/lanyard-pass.git
cd lanyard-pass
npm install
npm run dev
```

For a production build:

```bash
npm run build
```

## Configuration

Edit `src/config.ts` to swap in your own name, domain, QR link, roles, ID prefix, and contact email. Replace `public/logo-dark.svg` and `public/logo-light.svg` with your own SVG or PNG assets (update the paths in `src/config.ts` if the filenames change).

`qrUrl` accepts up to 42 UTF-8 bytes (automatically encoded as QR Version 2-M or 3-M).

## Project layout

- `src/config.ts` - brand text, roles, domain, logo paths, and defaults
- `src/lib/qr.ts` - standalone ISO-18004 QR encoder (Version 2-M / 3-M)
- `src/lib/cardRenderer.ts` - canvas renderers for card front, back, and lanyard strap
- `src/components/CardStudio.tsx` - form controls, live card preview, and PNG export
- `src/components/LanyardModal.tsx` - lazy-loaded Three.js modal with Verlet strap physics

## License

MIT
