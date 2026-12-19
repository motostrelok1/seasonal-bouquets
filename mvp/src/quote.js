export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; }
}
const invalid = message => { throw new ValidationError(message); };
function checkObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) invalid('Ожидается JSON-объект.');
}
function allowedFields(input, allowed) {
  for (const key of Object.keys(input)) if (!allowed.includes(key)) invalid('Неизвестный или недопустимый параметр.');
}
const find = (items, code, label) => items.find(x=>x.code===code) ?? invalid('Недопустимый '+label+'.');
const line = (code, quantity, unitKopecks, refundable=false) => ({
  code, quantity, unitKopecks,
  amountKopecks:unitKopecks === null ? null : quantity*unitKopecks, refundable
});
const sumKnown = lines => lines.reduce((sum,item)=>sum+(item.amountKopecks ?? 0),0);

export function quote(catalog, input) {
  checkObject(input);
  if (!catalog.demo || catalog.currency !== 'RUB') throw new Error('Only demo RUB catalog supported');
  const kind = input.kind;
  const base = {demo:true, payable:false, currency:catalog.currency, priceVersion:catalog.priceVersion, kind};
  if (kind === 'certificate') {
    allowedFields(input,['kind','nominalKopecks']);
    if (!Number.isSafeInteger(input.nominalKopecks) || !catalog.certificateNominalsKopecks.includes(input.nominalKopecks)) invalid('Недопустимый номинал сертификата.');
    const value=input.nominalKopecks;
    return {...base, pricingComplete:true, normalizedSelection:{kind,nominalKopecks:value}, lines:[line('certificate',1,value)], subtotalKopecks:value,totalKopecks:value,nextTotalKopecks:null};
  }
  if (kind !== 'subscription' && kind !== 'trial') invalid('Недопустимый тип расчёта.');
  allowedFields(input,kind==='subscription'
    ?['kind','format','quantity','periodDays','vase','deliveryZone','oldComposition']
    :['kind','format','quantity','vase','deliveryZone']);
  const f = find(catalog.formats,input.format,'формат');
  const quantity=input.quantity;
  if (!Number.isSafeInteger(quantity) || quantity<catalog.quantityRange.min || quantity>catalog.quantityRange.max) invalid('Укажите целое количество от 1 до 20.');
  if (!catalog.vaseOptions.includes(input.vase)) invalid('Недопустимый вариант вазы.');
  const zone=find(catalog.deliveryZones,input.deliveryZone,'вариант доставки');
  const normalizedSelection={kind,format:f.code,quantity,vase:input.vase,deliveryZone:zone.code};
  if (kind==='subscription') {
    if (!catalog.periodDays.includes(input.periodDays)) invalid('Выберите период 7, 14 или 30 дней.');
    const old = Object.hasOwn(input,'oldComposition') ? input.oldComposition : 'leave';
    if (!['leave','take'].includes(old)) invalid('Неизвестный вариант замены.');
    Object.assign(normalizedSelection,{periodDays:input.periodDays,oldComposition:old});
  }
  const composition=line('composition',quantity,kind==='subscription'?f.subscriptionKopecks:f.trialKopecks);
  const delivery=line('delivery',1,zone.priceKopecks);
  const lines=[composition,delivery];
  if (input.vase==='rent') lines.push(line('vase_rent',quantity,f.rentKopecks),line('refundable_deposit',quantity,f.depositKopecks,true));
  if (input.vase==='buy') lines.push(line('vase_purchase',quantity,f.buyKopecks));
  const subtotalKopecks=sumKnown(lines);
  const pricingComplete=zone.priceKopecks!==null;
  const nextTotalKopecks=kind==='subscription'&&pricingComplete
    ? composition.amountKopecks + delivery.amountKopecks + (input.vase==='rent' ? quantity*f.rentKopecks : 0) : null;
  return {...base,pricingComplete,normalizedSelection,lines,subtotalKopecks,totalKopecks:pricingComplete?subtotalKopecks:null,nextTotalKopecks};
}
