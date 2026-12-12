import { useFileDialog } from '@vueuse/core';
import { useTemplateRef } from 'vue';

// Use the page's real input for labels, permissions and native file selection.
// Release the FileList before asynchronous work, including validation failures.
// This also lets the user choose the same file again without a second change.
export function useUploadPicker(inputName, accept, receive) {
  const { open, onChange, reset } = useFileDialog({
    input: useTemplateRef(inputName), accept, multiple: false
  });
  onChange(files => {
    const file = files?.[0];
    if (!file) return; // reset() also notifies listeners.
    reset();
    return receive(file);
  });
  return open;
}
