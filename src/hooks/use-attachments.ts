import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from '@/lib/public-error';
import { uploadFile, type UploadedFile } from '@/lib/uploads';

// Files the person attaches to a message for an AI agent (<AgentChat> uses it): each goes up the moment
// it's picked, straight to Starty's file store, and the message is sent with their fileIds. The agent
// sees pictures, reads documents and can hand any of them to the capabilities it uses.
// Part of every app with an AI agent: keep it as it is.

const MAX_FILES = 10;
const FULL = `${MAX_FILES} files at most in one message.`;

type Item = {
  key: string;
  name: string;
  contentType: string;
  preview: string | null; // a local picture of an image, while the page shows it
  state: 'uploading' | 'done' | 'error';
  file?: UploadedFile;
  error?: string;
};

/** The files attached to the message being written: `add` uploads what the person picked, `ready` are
 * the uploaded ones to send, `busy` while any is still going up. `clear` after sending. */
export function useAttachments() {
  const [items, setItems] = useState<Item[]>([]);
  const shown = useRef(items);
  useEffect(() => {
    shown.current = items;
  });
  // Pictures made for the page are let go when it closes.
  useEffect(
    () => () => {
      for (const item of shown.current)
        if (item.preview) URL.revokeObjectURL(item.preview);
    },
    []
  );

  const change = (key: string, edit: Partial<Item>) =>
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...edit } : i)));

  const add = useCallback((picked: FileList | File[] | null) => {
    const room = MAX_FILES - shown.current.length;
    const files = Array.from(picked ?? []);
    const taken = files.slice(0, Math.max(room, 0));
    const fresh: Item[] = taken.map((file) => ({
      key: crypto.randomUUID(),
      name: file.name,
      contentType: file.type,
      preview: file.type.startsWith('image/')
        ? URL.createObjectURL(file)
        : null,
      state: 'uploading',
    }));
    if (files.length > taken.length)
      fresh.push({
        key: crypto.randomUUID(),
        name: files[taken.length]?.name ?? 'File',
        contentType: '',
        preview: null,
        state: 'error',
        error: FULL,
      });
    setItems((all) => [...all, ...fresh]);
    taken.forEach((file, at) => {
      const key = fresh[at]!.key;
      uploadFile(file).then(
        (done) => change(key, { state: 'done', file: done }),
        (error: unknown) =>
          change(key, { state: 'error', error: errorMessage(error) })
      );
    });
  }, []);

  const remove = useCallback((key: string) => {
    setItems((all) => {
      const gone = all.find((i) => i.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return all.filter((i) => i.key !== key);
    });
  }, []);

  const clear = useCallback(() => {
    for (const item of shown.current)
      if (item.preview) URL.revokeObjectURL(item.preview);
    setItems([]);
  }, []);

  return {
    items,
    ready: items.flatMap((i) => (i.file ? [i.file] : [])),
    busy: items.some((i) => i.state === 'uploading'),
    add,
    remove,
    clear,
  };
}

export type Attachments = ReturnType<typeof useAttachments>;
