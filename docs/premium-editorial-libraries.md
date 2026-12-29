# Premium editorial motion (preview only)

Exact base: 54d93c9a0d10b22d4a3f37734f6aa7842bd7de7e, three landing pages only.
No paid service, account, CDN request or framework migration. Original content, images, pricing, forms and analytics stay unchanged.
- GSAP 3.15.1 package: https://registry.npmjs.org/gsap/-/gsap-3.15.1.tgz ; source: https://github.com/greensock/GSAP/tree/3.15.1 ; free standard license: https://gsap.com/standard-license ; official installation https://gsap.com/docs/v3/Installation/.
  - Package SHA512 (npm integrity) 63yjWRFWj3QRP1UOuD8kcidCcy3nxb1mMRpwHr/xJRvPfm9GtWOXFAYUiL0ro1fgPq2nY53LR+98pAgy9BumBg==
  - gsap.min.js SHA256 3d1bea374ab1b703cc5c4105358eec63c4465efdc573931dc116e34a0a190c1b ; ScrollTrigger SHA256 b5bb360661f478f0ff6ffa11500d8ce5e2b6aaf6f7288237cdca3aac9548035a.
- Lenis 1.3.32: https://registry.npmjs.org/lenis/-/lenis-1.3.32.tgz ; official package/docs https://github.com/darkroomengineering/lenis/tree/v1.3.32 ; MIT license included.
  - Package SHA512 tDXuM5pj4RvZ3XIqp112ysB0k81Kzbv6I99vfk8QuDTTp2PEZ/3nZRRmYPPHCdvsTo4sgeU9O2gk2xazlTjDig==
  - lenis.min.js SHA256 be2b1f28bf56b848ae9e1a43edd0ab44def7f87ecd5268e1f7b6f4efce1a69dc.
- Actual React Bits AnimatedContent: https://github.com/DavidHDev/react-bits/blob/9dccc7e0f435e05c78c1464bce375cd37281b7d1/src/content/Animations/AnimatedContent/AnimatedContent.jsx ; blob 05bd1f042a1bc862a450902f6af8153e78c67ed8, license MIT + Commons Clause (commercial website use, not standalone resale/redistribution): https://github.com/DavidHDev/react-bits/blob/9dccc7e0f435e05c78c1464bce375cd37281b7d1/LICENSE.md. Original code stored under tools/rt-reactbits, only import routing adjusted to reuse the same GSAP global/ScrollTrigger. No separate product.
- React and ReactDOM 19.2.4, esbuild 0.25.12 pinned under tools/rt-reactbits, npm lock retained. React license included; bundled dependencies' notices retained. Build from tools/rt-reactbits: npm ci --ignore-scripts then node_modules/.bin/esbuild index.jsx --bundle --minify --format=esm --jsx=automatic --legal-comments=inline --define:process.env.NODE_ENV='"production"' --outfile=../../vendor/reactbits-island.js.
- Built island SHA256 9a0c6fac5455c7ad51133788f6f58e95d762220632e4b80702dd702ca2805a74.
- Approx gzip payload from original files: GSAP 28.4 KB (after document parsing, async), Lenis 6.9 KB desktop fine pointer only; React + ReactDOM island 62.0 KB plus ScrollTrigger 18.0 KB only when below-fold REAL RESULTS accent is visible. Never add React to initial viewport. Static accent visible with no JS or failures.
- GSAP: real hero image settling crop, photo entrances once on loaded real images, existing pricing and slider control feedback. Existing native mobile touch and anchor scroll; Lenis intercepts desktop wheel only outside controls, no touch sync.
- Explicit fallback: existing content is never hidden; reduced motion loads no new vendor scripts; vendor failure leaves static CSS and previous WAAPI photo/price/slider effects. This is a visual/functional preview, not a ranking/conversion claim.
