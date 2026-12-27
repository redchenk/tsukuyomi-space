// Keep inactive Hub and Gallery shelves coherent with management changes.
// The counter is per tab and never contains account information.
import { ref } from 'vue';
export const galleryRevision = ref(0);
export function galleryChanged() { galleryRevision.value++; }
