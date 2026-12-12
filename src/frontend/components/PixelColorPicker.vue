<script setup>
import { shallowRef, watch } from 'vue';
import {
  ColorAreaArea, ColorAreaRoot, ColorAreaThumb, ConfigProvider,
  SliderRoot, SliderThumb, SliderTrack, getSliderBackgroundStyle
} from 'reka-ui';
import { normalizeHexColor, paletteColor, paletteHex } from '../utils/pixelColor.mjs';

const props = defineProps({
  modelValue: { type: String, required: true },
  label: { type: String, required: true },
  translations: { type: Object, required: true }
});
const emit = defineEmits(['update:modelValue']);
const color = shallowRef(paletteColor(props.modelValue));
const hueTrack = getSliderBackgroundStyle(color.value, 'hue');

watch(() => props.modelValue, hex => { color.value = paletteColor(hex, color.value); });
function selectColor(next) {
  color.value = next;
  emit('update:modelValue', paletteHex(next));
}
// The pixel format accepts RRGGBB with or without a leading #. Keep Enter
// and IME submission on the native form and validate against that format.
function commitHex(input) {
  const hex = normalizeHexColor('#' + input.value.trim().replace(/^#/, ''));
  input.value = (hex || props.modelValue).slice(1);
  if (hex && hex !== props.modelValue) emit('update:modelValue', hex);
}
</script>

<template>
  <ConfigProvider :translations="translations">
    <div class="pw-color-picker">
      <!-- A new hue must also refresh the area when gray has no saturation. -->
      <ColorAreaRoot :key="color.h" v-slot="{ style }" :model-value="color" :aria-label="label"
        color-space="hsb" x-channel="saturation" y-channel="brightness" @update:color="selectColor">
        <ColorAreaArea class="pw-color-plane" :aria-label="label" :style="style">
          <ColorAreaThumb class="pw-color-cursor" :aria-description="modelValue" />
        </ColorAreaArea>
      </ColorAreaRoot>
      <SliderRoot class="pw-hue" :model-value="[color.h]" :max="360"
        @update:model-value="([h]) => selectColor({ ...color, h })">
        <SliderTrack class="pw-hue-track" :style="hueTrack" />
        <SliderThumb class="pw-color-cursor" :aria-label="translations.colorChannelHue" />
      </SliderRoot>
      <div class="pw-color-row">
        <label class="pw-native-color" :style="{ backgroundColor: modelValue }">
          <input type="color" :value="modelValue" :aria-label="label" @input="emit('update:modelValue', $event.target.value)">
        </label>
        <form class="pw-hex-field" @submit.prevent="commitHex($event.currentTarget.elements.hex)">
          <span>#</span>
          <input name="hex" :value="modelValue.slice(1)" maxlength="7" autocomplete="off" spellcheck="false"
            :aria-label="label + ' HEX'" @change="commitHex($event.target)">
          <small>HEX</small>
        </form>
      </div>
    </div>
  </ConfigProvider>
</template>
