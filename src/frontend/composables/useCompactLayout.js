import { createSharedComposable, useMediaQuery } from '@vueuse/core';

// Match the mobile sheet breakpoint in styles/jingyue/mobile.css, including
// when several cached routes are mounted at the same time.
export const useCompactLayout = createSharedComposable(() => useMediaQuery('(max-width: 860px)'));
