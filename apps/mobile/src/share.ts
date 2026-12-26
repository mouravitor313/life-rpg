import { capture, type Change } from '@life-rpg/module-gtd';
import { randomUUID } from 'expo-crypto';
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/**
 * "Compartilhar → life-rpg": o texto ou link vai direto para a caixa de entrada. Devolve um aviso para a tela.
 * Não usa `useIncomingShare` porque ele baixa a página de cada link só para descobrir o tipo.
 */
export function useSharedCapture(onChange: (change: Change) => Promise<void>): string | null {
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    const receive = () => {
      try {
        const text = getSharedPayloads()
          .filter((p) => p.shareType === 'text' || p.shareType === 'url')
          .map((p) => p.value)
          .join('\n');
        if (text.trim() === '') return;
        const change = capture(text, randomUUID(), new Date());
        void latest.current(change); // grava no aparelho nesta chamada
        clearSharedPayloads();
        setNotice(`Na caixa de entrada: ${change.item.title}`);
      } catch (e) {
        setNotice(`Não deu para receber o que foi compartilhado: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    receive();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') receive();
    });
    return () => sub.remove();
  }, []);

  return notice;
}
