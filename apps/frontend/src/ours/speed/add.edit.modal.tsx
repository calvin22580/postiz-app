'use client';
// OURS: the post editor, fetched just after the page has loaded, or at once
// when someone opens a post sooner.
import { FC } from 'react';
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { useModals } from '@gitroom/frontend/components/layout/new-modal';
import { DidNotLoad, part, whenQuiet } from '@gitroom/frontend/ours/speed/load.later';
import type { AddEditModalProps } from '../../components/new-launch/add.edit.modal';

export type { AddEditModalProps };

const editor = () => import('../../components/new-launch/add.edit.modal');

whenQuiet(editor);

// The editor's window has no close button of its own.
const EditorDidNotLoad: FC = () => <DidNotLoad onClose={useModals().closeAll} />;

export const AddEditModal = dynamic<AddEditModalProps>(() => part(editor, 'AddEditModal', EditorDidNotLoad), {
  ssr: false,
  loading: () => <LoadingComponent />,
});
