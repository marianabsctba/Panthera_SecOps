/* Dica que segue o mouse, usada nos gráficos e nos mapas. */
const dica = document.getElementById('dica');
const mostra = (e, t) => { dica.textContent = t; dica.hidden = false; const x = Math.min(Math.max(e.clientX, 120), innerWidth - 120); dica.style.left = `${x}px`; dica.style.top = `${Math.max(e.clientY, 60)}px`; };
export const some = () => { dica.hidden = true; }, passa = t => ({ onmousemove: e => mostra(e, t), onmouseleave: some });
addEventListener('hashchange', some);
