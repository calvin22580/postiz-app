// @vitest-environment jsdom
// OURS: the free posts page on a pretend server: a visitor who can't get posts
// now is shown the free trial, with its price, and keeps their advert's label.
// Offline render checks only; no running app, AI calls or network requests.
import { createElement, useEffect } from 'react';
import { SWRConfig } from 'swr';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@gitroom/helpers/utils/custom.fetch', () => ({ useFetch: () => mocks.fetch }));
vi.mock('@gitroom/frontend/components/layout/user.context', () => ({ useUser: (): undefined => undefined }));
// the robot check's code, turned away by an ad blocker
vi.mock('next/script', () => ({
  default: ({ onError }: { onError: () => void }) => {
    useEffect(() => onError(), []);
    return null;
  },
}));

import { ThreePostsPage } from '@gitroom/frontend/ours/three-posts/three.posts.page';

const TOKEN = 'a'.repeat(43);
let status: number;
// how the visitor's earlier try ended
let earlier: object;

beforeEach(() => {
  status = 409;
  earlier = {};
  window.location.hash = '';
  Element.prototype.scrollIntoView = vi.fn();
  mocks.fetch.mockImplementation(async (url: string) =>
    url.endsWith('/status') ? new Response(JSON.stringify(earlier)) : new Response('{}', { status }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (props: Parameters<typeof ThreePostsPage>[0] = {}) =>
  render(
    createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } },
      createElement(ThreePostsPage, { source: 'ad-chatgpt-b', photosOn: true, ...props }))
  );
const problem = async () => (await screen.findByTestId('three-posts-problem')).textContent;
const trial = () => screen.queryAllByTestId('three-posts-trial').map((link) => link.getAttribute('href'));
const askForWebsite = async () => {
  fireEvent.change(await screen.findByLabelText('Your website'), { target: { value: 'bakery.example' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Write my three posts' }));
};

describe('a visitor who can’t get posts now', () => {
  it.each([
    [409, 'given away all the free posts', 'before'],
    [429, 'a lot of tries', 'before'],
    [503, 'can’t start just now', 'after'],
    [403, 'confirm that you’re a person', 'after'],
    [500, 'Something went wrong', 'after'],
  ])('is shown the free trial after a %i, with what it costs', async (answer, words, place) => {
    status = answer;
    show({ photosOn: false });
    await askForWebsite();
    expect(await problem()).toContain(words);
    expect(trial()).toEqual(['/auth/trial?from=ad-chatgpt-b']);
    const { textContent } = screen.getByTestId('three-posts-onward');
    expect(textContent).toContain('Or start a free trial now');
    expect(textContent).toContain('£0 today.');
    expect(textContent).toContain('7-day free trial, then from £29 a month, charged automatically unless you cancel');
    expect(textContent).toContain('You need to add a card.');
    // posts from photos are only promised while the app writes them
    expect(textContent).not.toContain('20 photos');
    // and the form is still there, first when trying again could help
    const button = screen.getByRole('button', { name: 'Write my three posts' });
    const follows = screen.getByTestId('three-posts-onward').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows ? 'before' : 'after').toBe(place);
  });

  it('is shown it when the last place went while their posts were on the way', async () => {
    window.location.hash = TOKEN;
    earlier = { state: 'failed', id: 'p-1', problem: 'full', about: 'Plumber in Exampletown' };
    show();
    expect(await problem()).toContain('given away all the free posts');
    // there are no posts to take along
    expect(trial()).toEqual(['/auth/trial?from=ad-chatgpt-b']);
    expect(screen.getByTestId('three-posts-onward').textContent).toContain('Choose up to 20 photos from your phone.');
  });

  it('is shown it once when the robot check can’t work in their browser', async () => {
    show({ siteKey: 'site' });
    await waitFor(() => expect(trial()).toEqual(['/auth/trial?from=ad-chatgpt-b']));
    expect((screen.getByRole('button', { name: 'Write my posts' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    window.location.hash = TOKEN;
    earlier = { state: 'failed', id: 'p-1', problem: 'full', about: 'Plumber in Exampletown' };
    show({ siteKey: 'site' });
    await problem();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(trial()).toHaveLength(1);
  });

  it('takes the posts along when there are some', async () => {
    window.location.hash = TOKEN;
    const post = { text: 'A new tap.', date: '2027-01-02', from: [] as object[], photos: [1] };
    earlier = { state: 'ready', id: 'p-1', posts: [post], businessName: '', about: 'Plumber in Exampletown', demo: false };
    show();
    await screen.findByTestId('three-posts-post');
    expect(trial()).toEqual([`/auth/trial?from=ad-chatgpt-b#posts=${TOKEN}`]);
    expect(screen.queryByTestId('three-posts-onward')).toBeNull();
  });

  it('is only told what to put right when they can', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Write my posts' }));
    expect(await problem()).toContain('Add at least one photo');
    expect(trial()).toEqual([]);
    cleanup();
    status = 400;
    show({ photosOn: false });
    await askForWebsite();
    expect(await problem()).toContain('couldn’t open that address');
    expect(trial()).toEqual([]);
  });
});
