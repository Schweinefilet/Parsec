import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { resolveObjectId } from '../data/objectCatalog';

vi.mock('../components/SolarSystem3D', () => ({ default: () => <div data-testid="scene" /> }));
vi.mock('../components/SpaceDataStrip', () => ({ default: () => null }));
vi.mock('../components/LoadingScreen', () => ({ default: () => null }));
vi.mock('../components/SpacecraftViewer', () => ({ default: () => null }));
const { default: CategoryBrowser } = await import('./CategoryBrowser');

afterEach(cleanup);
const Where = () => <output>{useLocation().pathname}</output>;
const open = (path) => render(
    <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="*" element={<><CategoryBrowser /><Where /></>} /></Routes>
    </MemoryRouter>);

describe('an address for an object', () => {
    it('resolves the names people guess', () => {
        expect(resolveObjectId('moon')).toBe('luna');
        expect(resolveObjectId('Mars')).toBe('mars');
        expect(resolveObjectId('bogus')).toBeNull();
        expect(resolveObjectId(undefined)).toBeNull();
    });

    it('sends /object/moon to Luna', async () => {
        open('/object/moon');
        await waitFor(() => expect(screen.getByRole('status').textContent).toBe('/object/luna'));
    });

    it('says when there is no such object, with one heading and a way out', () => {
        open('/object/bogus');
        const h1 = screen.getAllByRole('heading', { level: 1 });
        expect(h1).toHaveLength(1);
        expect(h1[0]).toHaveTextContent('There is no such object');
        expect(screen.getByRole('button', { name: 'See the solar system' })).toBeInTheDocument();
    });

    it('takes the catalog out of the tab order while an object is open', () => {
        const { container } = open('/object/mars');
        expect(container.querySelector('#catalog')).toHaveAttribute('inert');
    });
});
