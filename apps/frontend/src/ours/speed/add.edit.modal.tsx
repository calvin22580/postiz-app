'use client';
// OURS: the post editor, fetched just after the page has loaded, or at once
// when someone opens a post sooner.
import dynamic from 'next/dynamic';
import { LoadingComponent } from '@gitroom/frontend/components/layout/loading';
import { part, whenQuiet } from '@gitroom/frontend/ours/speed/load.later';
import type { AddEditModalProps } from '../../components/new-launch/add.edit.modal';

export type { AddEditModalProps };

const editor = () => import('../../components/new-launch/add.edit.modal');

whenQuiet(editor);

export const AddEditModal = dynamic<AddEditModalProps>(() => part(editor, 'AddEditModal'), {
  ssr: false,
  loading: () => <LoadingComponent />,
});
