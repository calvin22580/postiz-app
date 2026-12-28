// OURS: the thread that page.cleaner.ts starts: a page in, its words out.
import { parentPort } from 'worker_threads';
import { CleanedPage, cleanHtml, CleanOptions } from '@gitroom/nestjs-libraries/ours/crawler/html.cleaner';

export interface PageToClean {
  html: string;
  url: string;
  options: CleanOptions;
}

export type CleanAnswer = { page: CleanedPage } | { error: string };

const answerTo = ({ html, url, options }: PageToClean): CleanAnswer => {
  try {
    return { page: cleanHtml(html, url, options) };
  } catch (e) {
    return { error: (e as Error).message };
  }
};

parentPort?.on('message', (page: PageToClean) => parentPort?.postMessage(answerTo(page)));
