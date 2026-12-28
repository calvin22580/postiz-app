'use client';
// OURS: the post editor, fetched just after the page has loaded, or at once
// when someone opens a post sooner.
import { FC } from 'react';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { DidNotLoad, whenQuiet, windowPart } from '@gitroom/frontend/ours/speed/load.later';

export type { AddEditModalProps } from '../../components/new-launch/add.edit.modal';

// The editor's window has no close button of its own.
const EditorDidNotLoad: FC = () => <DidNotLoad onClose={useModals().closeAll} />;

export const AddEditModal = windowPart(
  () => import('../../components/new-launch/add.edit.modal'),
  'AddEditModal',
  EditorDidNotLoad
);

whenQuiet(AddEditModal.fetched);
