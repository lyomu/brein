import { act, renderHook, waitFor } from '@testing-library/react';

import { useData } from '@/lib/use-data';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('useData', () => {
  it('drops a slow answer for the previous key, so it never replaces the newer one', async () => {
    const answers: Record<string, ReturnType<typeof deferred<string>>> = { a: deferred(), b: deferred() };
    const { result, rerender } = renderHook(({ id }) => useData(id, () => answers[id]!.promise, null as string | null), { initialProps: { id: 'a' } });
    // the page saved something and switched to b, then asked for a reload while a's loader was still current
    const staleReload = result.current.reload();
    rerender({ id: 'b' });
    await act(async () => answers.b!.resolve('goal b'));
    await waitFor(() => expect(result.current.data).toBe('goal b'));
    await act(async () => {
      answers.a!.resolve('goal a');
      await staleReload;
    });
    expect(result.current.data).toBe('goal b');
  });

  it('keeps only the latest of two reloads for the same key', async () => {
    const first = deferred<number>();
    const second = deferred<number>();
    const queue = [first, second];
    let calls = 0;
    const { result } = renderHook(() => useData('k', () => (calls++ === 0 ? Promise.resolve(0) : queue.shift()!.promise), -1));
    await waitFor(() => expect(result.current.data).toBe(0));
    let one!: Promise<void>, two!: Promise<void>;
    act(() => {
      one = result.current.reload();
      two = result.current.reload();
    });
    await act(async () => {
      second.resolve(2);
      await two;
      first.resolve(1);
      await one;
    });
    expect(result.current.data).toBe(2);
  });
});
