// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSpaceStrip } from './useSpaceStrip';

const reply = (json) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(json) });
const cell = (result, key) => result.current.find((c) => c.key === key);
let answers;

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    answers = {
        wheretheiss: () => reply({ latitude: -12.34, longitude: 56.78, altitude: 421.2, velocity: 27570 }),
        swpc: () => reply([{ proton_speed: 614, time_tag: '2026-12-24T00:00:00' }]),
        nasa: () => reply({ element_count: 43 }),
    };
    vi.stubGlobal('fetch', vi.fn((url) => {
        const key = Object.keys(answers).find((k) => String(url).includes(k));
        return key ? answers[key]() : Promise.reject(new Error('offline'));
    }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('the live strip', () => {
    it('shows no figure at all until one has been measured', () => {
        const { result } = renderHook(() => useSpaceStrip());
        for (const c of result.current.filter((x) => x.key !== 'moon')) expect(c.value).toBeUndefined();
    });

    it('takes the solar wind from NOAA, not from memory', async () => {
        const { result } = renderHook(() => useSpaceStrip());
        await settle();
        expect(cell(result, 'sol_wind')).toMatchObject({ value: '614' });
        expect(cell(result, 'iss_lat').value).toMatch(/12\.3/);
    });

    it('says so when a source never answers', async () => {
        answers.swpc = () => Promise.reject(new Error('down'));
        answers.wheretheiss = () => Promise.reject(new Error('down'));
        const { result } = renderHook(() => useSpaceStrip());
        await settle();
        expect(cell(result, 'sol_wind')).toMatchObject({ value: undefined, valueKey: 'ticker.unavailable' });
        expect(cell(result, 'iss_lat')).toMatchObject({ value: undefined, valueKey: 'ticker.unavailable' });
    });

    it('stops showing where the station was once that is a minute old', async () => {
        const { result } = renderHook(() => useSpaceStrip());
        await settle();
        expect(cell(result, 'iss_speed').value).toBeDefined();
        answers.wheretheiss = () => Promise.reject(new Error('down'));
        await settle(90_000);
        expect(cell(result, 'iss_speed').valueKey).toBe('ticker.unavailable');
        // Solar wind changes over hours; one missed minute is not news.
        expect(cell(result, 'sol_wind').value).toBe('614');
    });
});
