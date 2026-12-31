/* Longitude e latitude para posição no desenho. O gerador dos mapas usa as mesmas contas. */
const R = Math.PI / 180;
/* Projeção Natural Earth (Šavrič e outros, 2011), sem distorcer demais os polos. */
const natural = (lon, lat) => { const p = lat * R, a = p * p, b = a * a; return [lon * R * (0.8707 - 0.131979 * a + b * (-0.013791 + b * (0.003971 * a - 0.001529 * b))), p * (1.007226 + a * (0.015085 + b * (-0.044475 + 0.028874 * a - 0.005916 * b)))]; };
const mercator = (lon, lat) => [lon * R, Math.log(Math.tan(Math.PI / 4 + lat * R / 2))];
export const MUNDO = { largura: 10000, altura: 4400, posicao: (lon, lat) => { const [x, y] = natural(lon, lat); return [Math.round(5000 + x * 1828), Math.round(2520 - y * 1828)]; } };
export const BRASIL = { largura: 5000, altura: 4960, posicao: (lon, lat) => { const [x, y] = mercator(lon, lat); return [Math.round(150 + (x + 74 * R) * 6680), Math.round(700 - y * 6680)]; }, dentro: (lon, lat) => lon > -74.2 && lon < -28 && lat > -34 && lat < 5.5 };
