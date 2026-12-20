import assert from 'node:assert/strict';
import test from 'node:test';
import { copyText } from './clipboard.ts';

test('copyText returns false gracefully when neither clipboard API nor document exist', async () => {
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true });
    assert.equal(await copyText('hello'), false);
  } finally {
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
    else delete (globalThis as any).navigator;
    if (prevDocument) Object.defineProperty(globalThis, 'document', prevDocument);
    else delete (globalThis as any).document;
  }
});

test('copyText uses navigator.clipboard.writeText when available and returns true', async () => {
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let captured = '';
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: async (text: string) => {
            captured = text;
          }
        }
      },
      configurable: true
    });
    assert.equal(await copyText('zan-admin-ui'), true);
    assert.equal(captured, 'zan-admin-ui');
  } finally {
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
    else delete (globalThis as any).navigator;
  }
});

test('copyText falls back cleanly when navigator.clipboard.writeText rejects', async () => {
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        clipboard: {
          writeText: async () => {
            throw new Error('denied');
          }
        }
      },
      configurable: true
    });
    Object.defineProperty(globalThis, 'document', { value: undefined, configurable: true });
    assert.equal(await copyText('fallback'), false);
  } finally {
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator);
    else delete (globalThis as any).navigator;
    if (prevDocument) Object.defineProperty(globalThis, 'document', prevDocument);
    else delete (globalThis as any).document;
  }
});
