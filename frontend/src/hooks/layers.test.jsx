import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useCallback, useState } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { useEscape } from './useEscape';
import { useMenuKeys } from './useMenuKeys';
import { useGoBack } from './useGoBack';
import WhatsNew from '../components/WhatsNew';
import LanguagePicker from '../components/LanguagePicker';
import HeaderMenu from '../components/HeaderMenu';

afterEach(cleanup);
const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

describe('Escape', () => {
    const Layer = ({ on, fn, page }) => { useEscape(on, fn, { page }); return null; };

    it('closes only what was opened last', () => {
        const page = vi.fn(), panel = vi.fn(), menu = vi.fn();
        const ui = (menuOn, panelOn) => (<>
            <Layer on={menuOn} fn={menu} /><Layer on={panelOn} fn={panel} /><Layer on fn={page} page />
        </>);
        const { rerender } = render(ui(false, true));
        rerender(ui(true, true));
        esc();
        expect([menu, panel, page].map((f) => f.mock.calls.length)).toEqual([1, 0, 0]);
        rerender(ui(false, true)); esc();
        expect([menu, panel, page].map((f) => f.mock.calls.length)).toEqual([1, 1, 0]);
        rerender(ui(false, false)); esc();
        expect([menu, panel, page].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    });

    it('keeps the page underneath a panel that was already open', () => {
        const page = vi.fn(), panel = vi.fn();
        const { rerender } = render(<Layer key="a" on fn={panel} />);
        rerender(<><Layer key="a" on fn={panel} /><Layer key="b" on fn={page} page /></>);
        esc();
        expect(panel).toHaveBeenCalledTimes(1);
        expect(page).not.toHaveBeenCalled();
    });

    it('leaves the page alone when it closes the language list or the version panel', () => {
        const page = vi.fn(), close = vi.fn();
        const { unmount } = render(<MemoryRouter><Layer on fn={page} page /><LanguagePicker /></MemoryRouter>);
        fireEvent.click(screen.getByRole('button'));
        expect(screen.getByRole('listbox')).toBeInTheDocument();
        esc();
        expect(screen.queryByRole('listbox')).toBeNull();
        unmount();
        render(<><Layer on fn={page} page /><WhatsNew open onClose={close} currentVersion="6.0" /></>);
        esc();
        expect(close).toHaveBeenCalledTimes(1);
        expect(page).not.toHaveBeenCalled();
    });
});

describe('a dropdown', () => {
    const Menu = () => {
        const [open, setOpen] = useState(false);
        const close = useCallback(() => setOpen(false), []);
        const { triggerRef, listProps } = useMenuKeys(open, close);
        return (<>
            <button ref={triggerRef} onClick={() => setOpen(true)}>open</button>
            {open && (
                <div role="listbox" {...listProps}>
                    {['a', 'b', 'c'].map((o) => <button key={o} role="option" aria-selected={o === 'b'}>{o}</button>)}
                </div>
            )}
        </>);
    };
    const press = (key) => fireEvent.keyDown(document.activeElement, { key });

    it('opens on the chosen row and walks with the arrows', () => {
        render(<Menu />);
        fireEvent.click(screen.getByText('open'));
        expect(document.activeElement.textContent).toBe('b');
        press('ArrowDown'); expect(document.activeElement.textContent).toBe('c');
        press('ArrowDown'); expect(document.activeElement.textContent).toBe('a');
        press('ArrowUp'); expect(document.activeElement.textContent).toBe('c');
        press('Home'); expect(document.activeElement.textContent).toBe('a');
        press('End'); expect(document.activeElement.textContent).toBe('c');
    });

    it('closes on Escape and gives focus back to its button', () => {
        render(<Menu />);
        fireEvent.click(screen.getByText('open'));
        press('Escape');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(document.activeElement.textContent).toBe('open');
    });

    it('inside another menu keeps its rows to itself', () => {
        render(<MemoryRouter><HeaderMenu onShare={() => {}} onSkyClick={() => {}} onTrackerClick={() => {}} /></MemoryRouter>);
        fireEvent.click(screen.getByRole('button'));
        press('End');
        fireEvent.click(document.activeElement);          // the language row
        expect(document.activeElement).toHaveAttribute('role', 'option');
        press('Escape');
        expect(screen.queryByRole('listbox')).toBeNull();
        expect(screen.getByRole('menu')).toBeInTheDocument();
    });
});

describe('the version panel', () => {
    const Page = () => {
        const [open, setOpen] = useState(false);
        return (<>
            <button onClick={() => setOpen(true)}>version</button>
            <WhatsNew open={open} onClose={() => setOpen(false)} currentVersion="6.0" />
            <button>behind</button>
        </>);
    };

    it('takes focus, keeps it, and gives it back', () => {
        render(<Page />);
        const opener = screen.getByText('version');
        opener.focus();
        fireEvent.click(opener);
        const dialog = screen.getByRole('dialog');
        expect(dialog.contains(document.activeElement)).toBe(true);
        const first = document.activeElement;
        fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
        const last = document.activeElement;
        expect(dialog.contains(last)).toBe(true);
        expect(last).not.toBe(first);
        fireEvent.keyDown(last, { key: 'Tab' });
        expect(document.activeElement).toBe(first);
        esc();
        expect(document.activeElement).toBe(opener);
    });
});

describe('Go back', () => {
    beforeEach(() => window.history.replaceState(null, ''));
    const Back = () => {
        const go = useGoBack();
        const { pathname, search } = useLocation();
        return <button onClick={go}>{pathname + search}</button>;
    };
    const at = (entries) => render(
        <MemoryRouter initialEntries={entries}><Routes><Route path="*" element={<Back />} /></Routes></MemoryRouter>);

    it('returns to the page before, tab and all', () => {
        window.history.replaceState({ idx: 1 }, '');
        at(['/?tab=moons', '/object/titan']);
        fireEvent.click(screen.getByRole('button'));
        expect(screen.getByRole('button').textContent).toBe('/?tab=moons');
    });

    it('goes home from an address that was opened directly', () => {
        window.history.replaceState({ idx: 0 }, '');
        at(['/?tab=moons', '/object/titan']);
        fireEvent.click(screen.getByRole('button'));
        expect(screen.getByRole('button').textContent).toBe('/');
    });
});
