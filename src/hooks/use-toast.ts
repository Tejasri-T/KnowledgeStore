import { create } from 'zustand';

export type ToastVariant = 'info' | 'success' | 'error';

export type ToastPayload = {
  id: number;
  message: string;
  variant: ToastVariant;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
};

export type ShowToastOptions = {
  message: string;
  variant?: ToastVariant;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
};

type ToastState = {
  toast: ToastPayload | null;
  show: (options: ShowToastOptions) => void;
  hide: (id?: number) => void;
};

let nextToastId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toast: null,
  show: ({
    message,
    variant = 'info',
    durationMs = 3200,
    actionLabel,
    onAction,
  }) => {
    const id = nextToastId++;
    set({
      toast: {
        id,
        message,
        variant,
        durationMs,
        actionLabel,
        onAction,
      },
    });
  },
  hide: (id) =>
    set((state) => {
      if (id !== undefined && state.toast?.id !== id) {
        return state;
      }
      return { toast: null };
    }),
}));

export function useToast() {
  const show = useToastStore((state) => state.show);
  const hide = useToastStore((state) => state.hide);

  return { show, hide };
}
