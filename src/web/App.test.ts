import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { createQueryClient } from './App';

afterEach(() => onlineManager.setOnline(true));

describe('offline request behavior', () => {
  it('fails reads and writes in the current interaction instead of pausing them for reconnect', async () => {
    const client = createQueryClient();
    onlineManager.setOnline(false);

    const queryFn = vi.fn().mockRejectedValue(new Error('offline'));
    await expect(client.fetchQuery({ queryKey: ['offline-read'], queryFn })).rejects.toThrow('offline');
    expect(queryFn).toHaveBeenCalledTimes(1);

    const mutationFn = vi.fn().mockRejectedValue(new Error('offline'));
    const mutation = client.getMutationCache().build(client, { mutationFn });
    await expect(mutation.execute(undefined)).rejects.toThrow('offline');
    expect(mutationFn).toHaveBeenCalledTimes(1);

    onlineManager.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(queryFn).toHaveBeenCalledTimes(1);
    expect(mutationFn).toHaveBeenCalledTimes(1);
    client.clear();
  });
});

// A delayed retry can pause on focus even with reconnect refetch disabled.
it('settles a failed read while unfocused and does not resume it on focus', async () => {
  const client = createQueryClient();
  client.mount();
  focusManager.setFocused(false);
  const queryFn = vi.fn().mockRejectedValue(new Error('network'));
  await expect(client.fetchQuery({ queryKey: ['hidden'], queryFn })).rejects.toThrow('network');
  focusManager.setFocused(true);
  await new Promise((done) => setTimeout(done, 0));
  expect(queryFn).toHaveBeenCalledOnce();
  client.unmount();
  client.clear();
  focusManager.setFocused(undefined);
});
