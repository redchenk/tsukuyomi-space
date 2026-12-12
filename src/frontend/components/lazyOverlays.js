import { defineAsyncComponent } from 'vue';

// Route prefetch should warm the page, without mounting a hidden dialog
// or loading its sharing tools and preview image.
export const MobileSheet = defineAsyncComponent(() => import('./MobileSheet.vue'));
export const SocialShareDialog = defineAsyncComponent(() => import('./SocialShareDialog.vue'));
