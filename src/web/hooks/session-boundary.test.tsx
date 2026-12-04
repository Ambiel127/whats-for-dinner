import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../App';
import { SessionProvider, useSession } from './useSession';
import { useInventory } from './useInventory';
import { useCreateInventory } from './useCreateInventory';

vi.mock('../lib', async () => {
  const client = await import('../lib/client');
  const { httpApi } = await import('../lib/http');
  return { ...client, api: client.guardApiBySessionGeneration(httpApi) };
});

const active = { status: 'authenticated', username: 'admin', expiresAt: '2099-01-01T00:00:00.000Z' };
const anonymous = { status: 'anonymous', username: null, expiresAt: null };
const item = { id: 'new-item', displayName: '鸡蛋', ingredientId: null, quantity: 2, unit: '个', productionDate: null, expiryDate: null, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error('not initialized'); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

function Probe({ succeeded }: { succeeded: () => void }) {
  const session = useSession();
  const inventory = useInventory();
  const create = useCreateInventory();
  return <>
    <span data-testid="status">{session.status}</span>
    <span>{inventory.data?.map((row) => row.displayName).join(',')}</span>
    <button onClick={() => void session.logout()}>退出</button>
    <button onClick={() => void session.login('admin', 'test')}>登录</button>
    <button onClick={() => create.mutate({ displayName: '鸡蛋', quantity: 2, unit: '个', productionDate: null, expiryDate: null }, { onSuccess: succeeded })}>写入</button>
  </>;
}

describe('session boundaries with HTTP adapter and real query hooks', () => {
  it.each([200, 401])('discards obsolete mutation status %s after relogin without callbacks, cache refresh or logout', async (status) => {
    const pending = deferred<Response>();
    const succeeded = vi.fn();
    const fetchMock = vi.fn((path: RequestInfo | URL, init?: RequestInit) => {
      if (path === '/api/auth/session' || path === '/api/auth/login') return Promise.resolve(response(active));
      if (path === '/api/auth/logout') return Promise.resolve(response(anonymous));
      if (init?.method === 'POST') return pending.promise;
      return Promise.resolve(response({ items: [] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = createQueryClient();
    render(<QueryClientProvider client={client}><SessionProvider><Probe succeeded={succeeded} /></SessionProvider></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    await userEvent.click(screen.getByText('写入'));
    await userEvent.click(screen.getByText('退出'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    await userEvent.click(screen.getByText('登录'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    const calls = fetchMock.mock.calls.length;
    await act(async () => {
      pending.resolve(response(status === 200 ? item : { error: { code: 'unauthorized', message: '登录已过期' } }, status));
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(screen.getByTestId('status')).toHaveTextContent('authenticated');
    expect(succeeded).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(client.getQueryData(['inventory'])).toEqual([]);
    client.clear();
  });

  it('aborts pending HTTP reads, clears sensitive caches and disables mounted reads/session while locked', async () => {
    const pendingRead = deferred<Response>();
    let signal: AbortSignal | null | undefined;
    let inventoryCalls = 0;
    const fetchMock = vi.fn((path: RequestInfo | URL, init?: RequestInit) => {
      if (path === '/api/auth/session') return Promise.resolve(response(active));
      if (path === '/api/auth/logout') return Promise.reject(new Error('offline'));
      inventoryCalls++;
      signal = init?.signal;
      return pendingRead.promise;
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = createQueryClient();
    render(<QueryClientProvider client={client}><SessionProvider><Probe succeeded={vi.fn()} /></SessionProvider></QueryClientProvider>);
    await waitFor(() => expect(inventoryCalls).toBe(1));
    client.setQueryData(['recipes'], ['private']);
    await userEvent.click(screen.getByText('退出'));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('locallyLocked'));
    expect(signal?.aborted).toBe(true);
    expect(client.getQueryData(['recipes'])).toBeUndefined();
    const calls = fetchMock.mock.calls.length;
    await act(async () => {
      await client.invalidateQueries();
      focusManager.setFocused(false);
      onlineManager.setOnline(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(true);
      pendingRead.resolve(response({ items: [item] }));
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(fetchMock.mock.calls).toHaveLength(calls);
    expect(screen.getByTestId('status')).toHaveTextContent('locallyLocked');
    expect(client.getQueryData(['inventory'])).toBeUndefined();
    expect(client.getQueryCache().find({ queryKey: ['session'] })).toBeDefined();
    client.clear();
  });
  it('a current protected-read 401 makes the session anonymous and clears sensitive queries', async () => {
    const client = createQueryClient();
    client.setQueryData(['recipes'], ['private']);
    vi.stubGlobal('fetch', vi.fn((path: RequestInfo | URL) => Promise.resolve(
      path === '/api/auth/session' ? response(active) : response({ error: { code: 'unauthorized', message: '登录已过期' } }, 401),
    )));
    render(<QueryClientProvider client={client}><SessionProvider><Probe succeeded={vi.fn()} /></SessionProvider></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(client.getQueryData(['recipes'])).toBeUndefined();
    expect(client.getQueryData(['inventory'])).toBeUndefined();
    expect(client.getQueryData(['session'])).toMatchObject({ status: 'anonymous' });
    client.clear();
  });

});
