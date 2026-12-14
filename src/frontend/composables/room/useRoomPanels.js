import { reactive } from 'vue';

export const roomPanelButtons = [
  { id: 'chatPanel', label: '\u804a\u5929', icon: 'message' },
  { id: 'diaryPanel', label: '\u65e5\u8bb0', icon: 'book' },
  { id: 'profilePanel', label: '\u8d44\u6599', icon: 'user' },
  { id: 'notePanel', label: '\u4fbf\u7b7e', icon: 'note' }
];

// Desktop tabs select one workspace. On phones one tool can sit above the
// conversation, whose visibility is independent of the selected tool.
export function useRoomPanels() {
  return reactive({
    panelButtons: roomPanelButtons,
    desktopPanel: 'chatPanel',
    mobileTool: null,
    chatVisible: true
  });
}
