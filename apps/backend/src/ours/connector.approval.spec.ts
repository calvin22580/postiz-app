// OURS (2026-12-12): exercise the authenticated controller's old POST handler
// and route metadata without starting an HTTP server.
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectorController } from '@gitroom/backend/ours/connector.controller';
import { CHECK_POLICIES_KEY } from '@gitroom/backend/services/auth/permissions/permissions.ability';

vi.mock('@gitroom/nestjs-libraries/ours/connector/connector.service', () => ({ ConnectorService: class {} }));

describe('retired assistant approval', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['true', 'false'])('returns 410 before any checks or writes with the connector %s', async (setting) => {
    vi.stubEnv('OURS_MCP_CONNECTOR', setting);
    const access = vi.fn(() => { throw new Error('No service should be reached'); });
    const controller = new ConnectorController(new Proxy({}, { get: access }) as never);
    const handler = controller.approve;
    expect(Reflect.getMetadata(PATH_METADATA, ConnectorController)).toBe('/ours/connector');
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('/posts/:group/approve');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(CHECK_POLICIES_KEY, handler)).toBeUndefined();
    await expect(async () => controller.approve()).rejects.toMatchObject({
      status: 410, message: expect.stringContaining('calendar editor'),
    });
    expect(access).not.toHaveBeenCalled();
  });
});
