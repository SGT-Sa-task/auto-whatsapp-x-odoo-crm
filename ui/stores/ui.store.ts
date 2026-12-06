import { ref } from 'vue';
import { defineStore } from 'pinia';

export interface FeedbackState {
  text: string;
  isError: boolean;
}

/**
 * Tier 1 Store (Pure RAM): Transient UI state with zero IPC or disk persistence.
 */
export const useUiStore = defineStore('ui', () => {
  const feedback = ref<FeedbackState | null>(null);
  const activeModal = ref<string | null>(null);

  function setFeedback(text: string | null, isError = false): void {
    if (!text) {
      feedback.value = null;
      return;
    }
    feedback.value = { text, isError };
  }

  function clearFeedback(): void {
    feedback.value = null;
  }

  function openModal(name: string): void {
    activeModal.value = name;
  }

  function closeModal(): void {
    activeModal.value = null;
  }

  return {
    feedback,
    activeModal,
    setFeedback,
    clearFeedback,
    openModal,
    closeModal,
  };
});
