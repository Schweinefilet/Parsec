import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * "Go back": the page you came from, as you left it.
 *
 * A step back through the history restores the catalog tab and the scroll
 * position, which navigating to `/` threw away. Only when there is a page of
 * ours to go back to, though: react-router numbers its entries, so 0 (or no
 * number) means this address was opened directly, and the way out is home.
 */
export function useGoBack() {
    const navigate = useNavigate();
    return useCallback(() => {
        if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
        else navigate('/');
    }, [navigate]);
}
