// OURS: photo touch-ups with Google's Nano Banana 3 (Gemini API, official
// @google/genai SDK, generateContent). Request fields checked 09/12/2026
// against aistudio.google.com/docs/models/gemini-nano-banana-3 and the SDK's
// types: imageConfig.imageSize, imageConfig.background (TRANSPARENT for a
// cut-out) and imageConfig.task (UPSCALE). Without an aspect ratio the edit
// keeps the photo's own shape. Every image the model returns carries Google's
// invisible SynthID watermark.
import { Logger } from '@nestjs/common';
import {
  ApiError,
  Background,
  FinishReason,
  GenerateContentParameters,
  GenerateContentResponse,
  GoogleGenAI,
  ImageConfig,
  ImageTask,
  MediaModality,
  Modality,
} from '@google/genai';
import { AiCallUsage } from '@gitroom/nestjs-libraries/ours/ai/ai.usage.service';
import { EDIT_TIMEOUT_MS } from '@gitroom/nestjs-libraries/ours/photos/photo.config';
import {
  editInstruction,
  PhotoEditInput,
  PhotoEditor,
  PhotoEditorError,
  PhotoEditOutput,
} from '@gitroom/nestjs-libraries/ours/photos/editors/photo.editor';

// the one SDK call we make, so tests can stand in for Google
export type GenerateContent = (params: GenerateContentParameters) => Promise<GenerateContentResponse>;

const tokens = (details: { modality?: MediaModality; tokenCount?: number }[] | undefined, modality: MediaModality) =>
  (details || []).filter((d) => d.modality === modality).reduce((sum, d) => sum + (d.tokenCount || 0), 0);

// Tokens as Google bills them: input, text and thinking out, image out.
export const geminiUsage = (model: string, response: Pick<GenerateContentResponse, 'usageMetadata'> | undefined): AiCallUsage[] => {
  const usage = response?.usageMetadata;
  if (!usage) return [];
  const details = usage.candidatesTokensDetails;
  // without a breakdown, count every output token as image (the dearer rate)
  const imageOutputTokens = details?.length ? tokens(details, MediaModality.IMAGE) : usage.candidatesTokenCount || 0;
  const textOutputTokens = details?.length ? (usage.candidatesTokenCount || 0) - imageOutputTokens : 0;
  return [
    {
      provider: 'google',
      model,
      inputTokens: usage.promptTokenCount || 0,
      outputTokens: Math.max(0, textOutputTokens) + (usage.thoughtsTokenCount || 0),
      imageOutputTokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
  ];
};

const SAFETY_REASONS: string[] = [
  FinishReason.SAFETY,
  FinishReason.IMAGE_SAFETY,
  FinishReason.IMAGE_PROHIBITED_CONTENT,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
];

// The finished image: the last image part that isn't one of the model's
// interim "thought" images.
export const finalImage = (response: GenerateContentResponse) => {
  const parts = response.candidates?.[0]?.content?.parts || [];
  const images = parts.filter((p) => !p.thought && p.inlineData?.data && (p.inlineData.mimeType || '').startsWith('image/'));
  const last = images[images.length - 1];
  return last?.inlineData?.data ? Buffer.from(last.inlineData.data, 'base64') : null;
};

export class GeminiPhotoEditor implements PhotoEditor {
  readonly name = 'gemini' as const;
  private _logger = new Logger(GeminiPhotoEditor.name);
  private _generate: GenerateContent;

  constructor(
    apiKey: string,
    private _model: string,
    private _size: string,
    generate?: GenerateContent
  ) {
    if (generate) {
      this._generate = generate;
    } else {
      const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: EDIT_TIMEOUT_MS } });
      this._generate = (params) => ai.models.generateContent(params);
    }
  }

  imageConfig(input: Pick<PhotoEditInput, 'kind'>): ImageConfig {
    switch (input.kind) {
      case 'background':
        return { imageSize: this._size, background: Background.TRANSPARENT };
      case 'sharper':
        // upscaling goes to 2K, 4K or 8K only
        return { imageSize: this._size === '1K' ? '2K' : this._size, task: ImageTask.UPSCALE };
      default:
        return { imageSize: this._size, background: Background.OPAQUE };
    }
  }

  async edit(input: PhotoEditInput): Promise<PhotoEditOutput> {
    let response: GenerateContentResponse;
    try {
      response = await this._generate({
        model: this._model,
        contents: [
          {
            role: 'user',
            parts: [
              // an upscale takes the image alone: a text part is refused
              ...(input.kind === 'sharper' ? [] : [{ text: editInstruction(input) }]),
              { inlineData: { mimeType: 'image/jpeg', data: input.jpeg.toString('base64') } },
            ],
          },
        ],
        config: {
          responseModalities: [Modality.TEXT, Modality.IMAGE],
          imageConfig: this.imageConfig(input),
        },
      });
    } catch (e) {
      const status = e instanceof ApiError ? e.status : undefined;
      this._logger.warn(`Nano Banana call failed (${status ?? 'no status'}): ${(e as Error)?.message}`);
      throw new PhotoEditorError(
        `gemini call failed: ${status ?? ''} ${(e as Error)?.message}`,
        status === 429
          ? 'Our photo service is busy right now. Please try again in a few minutes.'
          : 'We couldn’t reach our photo service. Please try again.',
        [],
        // Google doesn't charge for a call it answers with an error; one that
        // was never answered (a timeout) may have been made and charged for
        status !== undefined
      );
    }

    const usages = geminiUsage(this._model, response);
    const blocked = response.promptFeedback?.blockReason;
    const finish = response.candidates?.[0]?.finishReason;
    if (blocked || (finish && SAFETY_REASONS.includes(finish))) {
      throw new PhotoEditorError(
        `gemini refused: ${blocked || finish}`,
        'Google’s safety checks wouldn’t touch up this photo. Try another photo or another touch-up.',
        usages
      );
    }
    const image = finalImage(response);
    if (!image) {
      throw new PhotoEditorError(
        `gemini returned no image (finish ${finish || 'none'})`,
        'The touch-up didn’t come back with a photo. Please try again.',
        usages
      );
    }
    return { image, cutout: input.kind === 'background', model: this._model, usages };
  }
}
