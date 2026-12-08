// Consultas usadas em mais de uma tela (o TanStack Query guarda e compartilha o resultado).
import { useQuery } from '@tanstack/react-query';
import type { Configuracao, Eu, PedidoRegistro } from '../../shared/tipos';
import { api } from './api';

export type StatusCA = { conectado: boolean; conectadoPor: string | null; conectadoEm: string | null; erro: string | null; configurado: boolean; colarCodigo: boolean };

export const useEu = () => useQuery({ queryKey: ['eu'], queryFn: () => api<Eu>('/api/eu'), staleTime: 60_000, retry: false });
export const useStatusCA = () => useQuery({ queryKey: ['conta-azul'], queryFn: () => api<StatusCA>('/api/conta-azul/status'), refetchInterval: 60_000 });
export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api<Configuracao & { iaConfigurada: boolean }>('/api/config') });
// a lista de pedidos é atualizada a cada 15 s (pega o que outras pessoas mudaram)
export const usePedidos = () => useQuery({ queryKey: ['pedidos'], queryFn: () => api<PedidoRegistro[]>('/api/pedidos'), refetchInterval: 15_000 });
