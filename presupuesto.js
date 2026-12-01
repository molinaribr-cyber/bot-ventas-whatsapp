// Presupuestos en PDF: los precios los toma el servidor de la tabla del catálogo (el bot solo indica las especificaciones).
const PDFDocument = require('pdfkit');

const BLUE = '#2A86D1';
const NAVY = '#0B1530';
const GRAY = '#5B6270';
const LIGHT = '#EEF5FC';
const LINE = '#D5DEE9';

const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const money = (n) => '$' + Number(n).toLocaleString('es-AR');

// Valida las especificaciones que pidió el bot y completa los precios desde el catálogo.
function priceItems(catalog, items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 4) return { error: 'cantidad de opciones inválida (1 a 4)' };
  const out = [];
  for (const it of items) {
    const ancho = Number(it?.ancho_mm);
    const largo = Number(it?.largo_m);
    const rollos = Number(it?.rollos);
    const fondo = String(it?.fondo || '').toLowerCase().trim();
    if (!['transparente', 'blanco'].includes(fondo)) return { error: `fondo inválido: ${fondo}` };
    let row;
    let colores = clip(it?.colores, 60);
    if (rollos === 18) {
      row = (catalog.pedido_reducido_18_rollos?.precios || []).find((r) => r.ancho_mm === ancho && r.largo_m === largo && r.fondo === fondo);
      if (row) {
        if (colores && (!/negro|rojo/i.test(colores) || (/negro/i.test(colores) && /rojo/i.test(colores)))) {
          return { error: 'el pedido de 18 rollos es solo en un color: negro o rojo' };
        }
        colores = colores || '1 color (negro o rojo)';
      }
    } else {
      row = catalog.tabla_de_precios.precios.find((r) => r.ancho_mm === ancho && r.largo_m === largo && r.fondo === fondo && r.rollos === rollos);
      colores = colores || 'Hasta 3 colores';
    }
    if (!row) return { error: `combinación no disponible: ${ancho} mm x ${largo} m, ${fondo}, ${rollos} rollos` };
    out.push({
      ancho_mm: ancho,
      largo_m: largo,
      fondo,
      rollos,
      colores,
      por_rollo: row.precio_por_rollo_ars,
      total: row.total_ars,
    });
  }
  return { items: out };
}

function quoteTotal(item, factura) {
  return item.total + (factura ? Math.round(item.total * 0.21) : 0);
}

function quoteText(items, factura) {
  return items.map((item) => {
    const aprox = item.por_rollo * item.rollos !== item.total ? ' aprox.' : '';
    const total = money(quoteTotal(item, factura));
    const unit = factura ? '' : ` (${money(item.por_rollo)} por rollo${aprox})`;
    return `${item.ancho_mm} mm × ${item.largo_m} m, fondo ${item.fondo}, ${item.rollos} rollos: *${total}*${unit}`;
  }).join('\n') + (factura ? '\nPrecios con IVA.' : '\nPrecios sin IVA.');
}

function drawCell(doc, text, x, y, w, opts = {}) {
  doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 9.5).fillColor(opts.color || NAVY);
  doc.text(text, x + 6, y, { width: w - 12, align: opts.align || 'left' });
}

// o: { catalog, numero, fecha, cliente, items (con precios), factura, entrega, notas, logoPath, whatsapp }
function buildQuotePdf(o) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: { Title: `Presupuesto ${o.numero}`, Author: o.catalog.negocio.nombre },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const L = 40;
    const W = 515;

    // Encabezado
    try {
      doc.image(o.logoPath, L, 34, { width: 74 });
    } catch {}
    doc.font('Helvetica-Bold').fontSize(24).fillColor(BLUE).text('PRESUPUESTO', L + 90, 44, { width: W - 90, align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor(GRAY).text(`N° ${o.numero}`, L + 90, 74, { width: W - 90, align: 'right' });
    doc.text(`Fecha: ${o.fecha}`, L + 90, 88, { width: W - 90, align: 'right' });
    doc.moveTo(L, 122).lineTo(L + W, 122).lineWidth(1.5).strokeColor(BLUE).stroke();

    // Cliente
    let y = 136;
    doc.font('Helvetica').fontSize(9).fillColor(GRAY).text('PARA', L, y);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(NAVY).text(clip(o.cliente, 80) || 'Cliente', L, y + 12, { width: W });
    y = doc.y + 14;

    // Tabla
    const cols = [
      { t: 'Producto', w: 140 },
      { t: 'Fondo', w: 80 },
      { t: 'Colores', w: 88 },
      { t: 'Rollos', w: 44, a: 'center' },
      { t: 'Por rollo', w: 66, a: 'right' },
      { t: o.factura ? 'Total s/IVA' : 'Total', w: 97, a: 'right' },
    ];
    let x = L;
    doc.rect(L, y, W, 22).fill(BLUE);
    cols.forEach((c) => {
      drawCell(doc, c.t, x, y + 6.5, c.w, { bold: true, color: '#FFFFFF', size: 9, align: c.a });
      x += c.w;
    });
    y += 22;

    o.items.forEach((it, i) => {
      const nombre = `${o.items.length > 1 ? `Opción ${i + 1}: ` : ''}Cinta personalizada ${it.ancho_mm} mm x ${it.largo_m} m`;
      doc.font('Helvetica-Bold').fontSize(9.5);
      const h = Math.max(doc.heightOfString(nombre, { width: cols[0].w - 12 }), doc.heightOfString(it.colores, { width: cols[2].w - 12 })) + 14;
      if (i % 2 === 1) doc.rect(L, y, W, h).fill(LIGHT);
      x = L;
      const vals = [
        [nombre, { bold: true }],
        [it.fondo[0].toUpperCase() + it.fondo.slice(1), {}],
        [it.colores, {}],
        [String(it.rollos), { align: 'center' }],
        [money(it.por_rollo), { align: 'right' }],
        [money(it.total), { align: 'right', bold: true }],
      ];
      vals.forEach(([v, op], ci) => {
        drawCell(doc, v, x, y + 7, cols[ci].w, op);
        x += cols[ci].w;
      });
      y += h;
      doc.moveTo(L, y).lineTo(L + W, y).lineWidth(0.5).strokeColor(LINE).stroke();
    });
    y += 10;

    // IVA
    if (o.factura) {
      doc.font('Helvetica-Bold').fontSize(10).fillColor(NAVY).text('Con factura: se suma IVA 21%', L, y);
      y += 16;
      o.items.forEach((it, i) => {
        const iva = Math.round(it.total * 0.21);
        const linea = `${o.items.length > 1 ? `Opción ${i + 1}: ` : ''}${money(it.total)} + IVA 21% ${money(iva)} = `;
        doc.font('Helvetica').fontSize(10).fillColor(NAVY).text(linea, L, y, { continued: true });
        doc.font('Helvetica-Bold').text(`${money(quoteTotal(it, true))}`);
        y = doc.y + 3;
      });
      y += 6;
    } else {
      doc.font('Helvetica').fontSize(8.5).fillColor(GRAY).text('Precios en pesos argentinos. IVA no incluido.', L, y);
      y = doc.y + 8;
    }

    // Condiciones
    const c = o.catalog;
    const lineas = [
      ['Forma de pago', 'Únicamente por transferencia bancaria: 50% para comenzar la producción y 50% contra entrega (en envíos al interior, antes del despacho).'],
      ['Plazo de producción', '15 días desde la confirmación del pedido (diseño aprobado y 50% acreditado).'],
      ['Incluye', 'Matriz de impresión sin cargo. Antes de producir te enviamos un boceto digital para que lo apruebes.'],
      ['Entrega', `Retiro por el local (${c.negocio.local.split(',')[0]}). En CABA enviamos en moto sin costo. A GBA lo coordina una persona del equipo. Al interior, por el expreso que elijas, a cargo del cliente.`],
    ];
    if (o.entrega) lineas.push(['Entrega elegida', clip(o.entrega, 80)]);
    if (o.notas) lineas.push(['Observaciones', clip(o.notas, 220)]);

    doc.font('Helvetica').fontSize(9);
    const alturas = lineas.map(([k, v]) => doc.heightOfString(`${k}: ${v}`, { width: W - 28 }) + 5);
    const boxH = alturas.reduce((a, b) => a + b, 0) + 34;
    if (y + boxH > 740) {
      doc.addPage();
      y = 40;
    }
    doc.roundedRect(L, y, W, boxH, 6).fill(LIGHT);
    doc.font('Helvetica-Bold').fontSize(10).fillColor(BLUE).text('CONDICIONES', L + 14, y + 11);
    let yy = y + 28;
    lineas.forEach(([k, v], i) => {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(NAVY).text(`${k}: `, L + 14, yy, { width: W - 28, continued: true });
      doc.font('Helvetica').fillColor(NAVY).text(v);
      yy += alturas[i];
    });
    y += boxH + 10;
    doc.font('Helvetica').fontSize(8.5).fillColor(GRAY).text('Los precios se actualizan periódicamente.', L, y, { width: W });

    // Pie
    doc.page.margins.bottom = 0;
    doc.moveTo(L, 780).lineTo(L + W, 780).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font('Helvetica').fontSize(8.5).fillColor(GRAY);
    doc.text(`${c.negocio.nombre} · cintapersonalizada.com.ar · ${c.negocio.local.split(',')[0]}, CABA`, L, 788, { width: W, align: 'center' });
    doc.text(`${c.negocio.horario_atencion}${o.whatsapp ? ' · WhatsApp ' + o.whatsapp : ''}`, L, 801, { width: W, align: 'center' });
    doc.end();
  });
}

module.exports = { priceItems, buildQuotePdf, quoteText, quoteTotal };
