'use client';
// OURS: the post editor, fetched just after the page has loaded, or at once
// when someone opens a post sooner.
import { FC, useEffect, useState } from 'react';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { DidNotLoad, part, whenQuiet } from '@gitroom/frontend/ours/speed/load.later';
import type { AddEditModalProps } from '../../components/new-launch/add.edit.modal';

export type { AddEditModalProps };

let real: FC<AddEditModalProps> | undefined;
const editor = async () => {
  const all = await import('../../components/new-launch/add.edit.modal');
  real = all.AddEditModal;
  return all;
};

whenQuiet(editor);

// The editor's window has no close button of its own.
const EditorDidNotLoad: FC = () => <DidNotLoad onClose={useModals().closeAll} />;

// Not next/dynamic, which remembers a failure: an owner who closes the message
// and opens the editor again gets another try, and keeps what they had typed.
export const AddEditModal: FC<AddEditModalProps> = (props) => {
  const [Editor, setEditor] = useState(() => real);
  useEffect(() => {
    if (!Editor) part(editor, 'AddEditModal', EditorDidNotLoad).then((got) => setEditor(() => got));
  }, [Editor]);
  return Editor ? <Editor {...props} /> : <LoadingComponent />;
};
