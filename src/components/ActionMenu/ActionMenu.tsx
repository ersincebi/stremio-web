// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import { getInterfaceRect, getInterfaceScale } from 'stremio/common/interfaceScale';
import ConfirmButton from 'stremio/components/ConfirmButton';
import styles from './ActionMenu.less';

const VIEWPORT_PADDING = 8;
// Sent to the trigger to open the menu at the mouse pointer (a right click) instead of under the trigger.
const OPEN_AT_EVENT = 'actionmenu:open-at';
const HIDDEN_MENU_STYLE: React.CSSProperties = { visibility: 'hidden' };

type Option = {
    label: string,
    title?: string,
    value: string,
    confirm?: {
        label: string,
        question: string,
    },
};

type ActionMenuSelectEvent = {
    type: 'select',
    value: string,
    reactEvent: React.MouseEvent<HTMLElement>,
    nativeEvent: MouseEvent,
};

type Props = {
    className?: string,
    title?: string,
    tabIndex?: number,
    options: Option[],
    children: React.ReactNode,
    onOpen?: () => void,
    onClose?: () => void,
    onSelect: (event: ActionMenuSelectEvent) => void,
};

type Position = {
    top: number,
    left: number,
};

const ActionMenu = ({ className, title, tabIndex, options, children, onOpen, onClose, onSelect }: Props) => {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<Position | null>(null);
    const anchorRef = useRef<{ x: number, y: number } | null>(null);

    const openMenu = useCallback(() => {
        setOpen(true);
        onOpen?.();
    }, [onOpen]);

    const closeMenu = useCallback(() => {
        anchorRef.current = null;
        setOpen(false);
        setPosition(null);
        onClose?.();
    }, [onClose]);

    useEffect(() => {
        const trigger = triggerRef.current;
        if (!trigger) return;

        const onOpenAt = (event: Event) => {
            const { x, y } = (event as CustomEvent<{ x: number, y: number }>).detail;
            const scale = getInterfaceScale();
            anchorRef.current = { x: x / scale, y: y / scale };
            openMenu();
        };

        trigger.addEventListener(OPEN_AT_EVENT, onOpenAt);
        return () => trigger.removeEventListener(OPEN_AT_EVENT, onOpenAt);
    }, [openMenu]);

    const closeMenuAndRestoreFocus = useCallback(() => {
        closeMenu();
        triggerRef.current?.focus();
    }, [closeMenu]);

    useLayoutEffect(() => {
        if (!open || !triggerRef.current || !menuRef.current) return;

        const anchor = anchorRef.current;
        const triggerRect = anchor ? new DOMRect(anchor.x, anchor.y, 0, 0) : getInterfaceRect(triggerRef.current);
        const menuRect = getInterfaceRect(menuRef.current);
        const viewportWidth = window.innerWidth / getInterfaceScale();
        const viewportHeight = window.innerHeight / getInterfaceScale();
        const maxTop = viewportHeight - menuRect.height - VIEWPORT_PADDING;
        const maxLeft = viewportWidth - menuRect.width - VIEWPORT_PADDING;
        const preferredTop = triggerRect.bottom + menuRect.height <= viewportHeight - VIEWPORT_PADDING
            ? triggerRect.bottom
            : triggerRect.top - menuRect.height;
        const preferredLeft = triggerRect.left + menuRect.width <= viewportWidth - VIEWPORT_PADDING
            ? triggerRect.left
            : triggerRect.right - menuRect.width;

        setPosition({
            top: Math.max(VIEWPORT_PADDING, Math.min(preferredTop, maxTop)),
            left: Math.max(VIEWPORT_PADDING, Math.min(preferredLeft, maxLeft))
        });
    }, [open]);

    useLayoutEffect(() => {
        if (position) {
            menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
        }
    }, [position]);

    const layerOnClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) {
            closeMenuAndRestoreFocus();
        }
    }, [closeMenuAndRestoreFocus]);

    const layerOnMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        if (event.button === 2 && event.target === event.currentTarget) {
            closeMenu();
        }
    }, [closeMenu]);

    const menuOnKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeMenuAndRestoreFocus();
            return;
        }

        if (event.key === 'Tab') {
            closeMenuAndRestoreFocus();
            return;
        }

        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
        const nextIndex = event.key === 'ArrowDown'
            ? (currentIndex + 1) % items.length
            : event.key === 'ArrowUp'
                ? (currentIndex - 1 + items.length) % items.length
                : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                        ? items.length - 1
                        : null;

        if (nextIndex !== null && items.length > 0) {
            event.preventDefault();
            items[nextIndex].focus();
        }
    }, [closeMenuAndRestoreFocus]);

    const optionOnClick = useCallback((event: React.MouseEvent<HTMLElement>) => {
        const value = event.currentTarget.dataset.value;
        if (typeof value !== 'string') return;

        closeMenuAndRestoreFocus();
        onSelect({
            type: 'select',
            value,
            reactEvent: event,
            nativeEvent: event.nativeEvent
        });
    }, [closeMenuAndRestoreFocus, onSelect]);

    const portalContainer = triggerRef.current?.closest('.route-container') ?? document.body;

    return (
        <React.Fragment>
            <button
                ref={triggerRef}
                type={'button'}
                className={classNames(styles['trigger'], className, { 'active': open })}
                title={title}
                aria-label={title}
                aria-haspopup={'menu'}
                aria-expanded={open}
                tabIndex={tabIndex}
                onClick={openMenu}
            >
                {children}
            </button>
            {
                open ?
                    createPortal(
                        <div className={styles['layer']} onClick={layerOnClick} onMouseDown={layerOnMouseDown}>
                            <div
                                ref={menuRef}
                                className={styles['menu-container']}
                                style={position ?? HIDDEN_MENU_STYLE}
                                role={'menu'}
                                aria-label={title}
                                onKeyDown={menuOnKeyDown}
                            >
                                {options.map((option) => {
                                    const props = {
                                        type: 'button',
                                        className: styles['option-container'],
                                        title: option.title ?? option.label,
                                        'data-value': option.value,
                                        role: 'menuitem',
                                        tabIndex: -1,
                                        children: <span className={styles['label']}>{option.label}</span>,
                                    } as const;

                                    return option.confirm !== undefined ?
                                        <ConfirmButton key={option.value} {...props} title={undefined} component={'button'} confirm={option.confirm.label} question={option.confirm.question} onConfirm={optionOnClick} />
                                        :
                                        <button key={option.value} {...props} onClick={optionOnClick} />;
                                })}
                            </div>
                        </div>,
                        portalContainer
                    )
                    :
                    null
            }
        </React.Fragment>
    );
};

export default ActionMenu;
