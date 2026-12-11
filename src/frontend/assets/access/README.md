# Sea shrine entrance

To regenerate both openings, both endings and both posters, run this command from the repository root with Chrome and an FFmpeg build with libx264 available.

```sh
node scripts/render-access-shrine.mjs /path/to/tsukuyomi-shrine
```

The artwork directory supplies `assets/entry-tunnel.mp4` and its optical shader in `src/crossing.js`. The rest comes from the site's scene in `src/frontend/services/shrine/` and its textures in `shrine/materials/`. Set `FFMPEG` or `PW_CHANNEL` to override the encoder executable or Chromium channel.
