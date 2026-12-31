/* Desenho do workflow. Com `mover`, os nós podem ser arrastados. */
import { h, s } from './base.js';
const L = 138, A = 46, NOME = { inicio: 'Início', parada: 'Parada', texto: 'Texto', avaliar: 'Avaliar', notificar: 'Notificar', atualizar: 'Atualizar', acao: 'Ação do usuário', esperar: 'Esperar', evento: 'Evento' };
export function desenhar(f, { atual, escolher, mover } = {}) {
  const el = h('div.desenho'), W = Math.max(...f.nos.map(n => n.x)) + L + 60, H = Math.max(...f.nos.map(n => n.y)) + A + 60, svg = s('svg', { width: W, height: H, role: 'img', 'aria-label': 'Desenho do workflow' }), por = new Map(f.nos.map(n => [n.id, n])), id = `seta${Math.random().toString(36).slice(2)}`;
  const pinta = () => {
    const rotulos = [];
    svg.replaceChildren(s('defs', {}, s('marker', { id, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' }, s('path', { d: 'M0 0L8 4L0 8z', class: 'ponta' }))));
    for (const t of f.transicoes) {
      const a = por.get(t.de), b = por.get(t.para); if (!a || !b) continue;
      const dir = b.x > a.x + L ? 1 : b.x + L < a.x ? -1 : 0, x1 = dir ? a.x + (dir > 0 ? L : 0) : a.x + L / 2, y1 = dir ? a.y + A / 2 : a.y + (b.y > a.y ? A : 0), x2 = dir ? b.x + (dir > 0 ? 0 : L) : b.x + L / 2, y2 = dir ? b.y + A / 2 : b.y + (b.y > a.y ? 0 : A), k = dir ? Math.max(24, Math.abs(x2 - x1) / 2) * dir : 0, q = dir ? 0 : (y2 - y1) / 2;
      svg.append(s('path', { d: `M${x1} ${y1}C${x1 + k} ${y1 + q} ${x2 - k} ${y2 - q} ${x2} ${y2}`, 'marker-end': `url(#${id})` }));
      if (t.nome) { const tx = s('text', { x: x1 + (x2 - x1) * .42, y: y1 + (y2 - y1) * .42 - (Math.abs(y2 - y1) < 20 && Math.abs(x2 - x1) < 110 ? A / 2 + 6 : 4), class: 'rotulo-seta', 'text-anchor': 'middle' }); tx.textContent = t.nome; rotulos.push(tx); }
    }
    for (const n of f.nos) {
      const a = s('text', { x: 10, y: 19 }), b = s('text', { x: 10, y: 35, class: 'tipo' }); a.textContent = n.nome.length > 20 ? `${n.nome.slice(0, 19)}…` : n.nome; b.textContent = NOME[n.tipo];
      const g = s('g', { class: `no ${n.tipo}${n.id === atual ? ' atual' : ''}`, transform: `translate(${n.x} ${n.y})`, tabindex: escolher ? 0 : null, onkeydown: e => e.key === 'Enter' && escolher?.(n) }, s('rect', { width: L, height: A, rx: 7 }), a, b);
      g.addEventListener('pointerdown', e => { if (!escolher && !mover) return; e.preventDefault(); const x0 = e.clientX, y0 = e.clientY, ox = n.x, oy = n.y; let andou = false; const m = k => { if (!mover) return; andou = true; n.x = Math.max(0, Math.round((ox + k.clientX - x0) / 10) * 10); n.y = Math.max(0, Math.round((oy + k.clientY - y0) / 10) * 10); pinta(); }, u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); if (andou) mover(n); else escolher?.(n); }; addEventListener('pointermove', m); addEventListener('pointerup', u); });
      svg.append(g);
    }
    svg.append(...rotulos);
  };
  pinta(); el.append(svg); const n = por.get(atual); if (n) requestAnimationFrame(() => { el.scrollLeft = n.x - 200; el.scrollTop = n.y - 200; }); return el;
}
