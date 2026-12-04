import { onlineManager } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ConsumptionEvent, InventoryItem } from '../../shared/types';
import { createMockApi } from './mock';
import {
  advanceSessionGeneration,
  guardApiBySessionGeneration,
  notifyUnauthorized,
  setUnauthorizedListener,
  StaleSessionRequestError,
} from './client';

function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error('deferred promise was not initialized');
  };
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('session generation response guard', () => {
  it('discards late read and mutation results from the previous generation', async () => {
    const client = createMockApi();
    const read = deferred<InventoryItem[]>();
    const write = deferred<ConsumptionEvent>();
    const startRead = vi.fn(() => read.promise);
    const startWrite = vi.fn(() => write.promise);
    client.inventory.list = startRead;
    client.consumption.undo = startWrite;
    const guarded = guardApiBySessionGeneration(client);

    const staleRead = guarded.inventory.list();
    const staleMutation = guarded.consumption.undo('event-old');
    expect(startRead).toHaveBeenCalledOnce();
    expect(startWrite).toHaveBeenCalledOnce();
    advanceSessionGeneration();
    read.resolve([]);
    write.resolve({
      id: 'event-old',
      status: 'undone',
      recipeId: null,
      recipeTitle: null,
      items: [],
      reversesEventId: 'event-parent',
      occurredAt: '2026-10-16T00:00:00.000Z',
    });

    await expect(staleRead).rejects.toBeInstanceOf(StaleSessionRequestError);
    await expect(staleMutation).rejects.toBeInstanceOf(StaleSessionRequestError);
  });

  it('ignores a late 401 from an obsolete request generation', () => {
    const listener = vi.fn();
    setUnauthorizedListener(listener);
    const oldGeneration = advanceSessionGeneration();
    advanceSessionGeneration();

    notifyUnauthorized(oldGeneration);

    expect(listener).not.toHaveBeenCalled();
    setUnauthorizedListener(null);
  });
});

it('rejects offline reads and mutations before adapters run, without reconnect replay', async () => {
  const client = createMockApi();
  const read = vi.spyOn(client.inventory, 'list');
  const write = vi.spyOn(client.inventory, 'remove');
  const guarded = guardApiBySessionGeneration(client);
  onlineManager.setOnline(false);
  try {
    await expect(guarded.inventory.list()).rejects.toMatchObject({ code: 'network_error' });
    await expect(guarded.inventory.remove('item')).rejects.toMatchObject({ code: 'network_error' });
  } finally {
    onlineManager.setOnline(true);
  }
  await new Promise((done) => setTimeout(done, 0));
  expect(read).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
