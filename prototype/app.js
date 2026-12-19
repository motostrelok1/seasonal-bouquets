'use strict';
const rates={S:{name:'Камерный',subscription:2900,trial:3500,rent:300,buy:1500},M:{name:'Интерьерный',subscription:4900,trial:5500,rent:500,buy:2500},L:{name:'Премиум',subscription:7900,trial:8900,rent:700,buy:4500}};
const zones=[{name:'Москва, внутри МКАД',price:700},{name:'До 20 км за МКАД',price:1200},{name:'Более 20–50 км за МКАД',price:1800},{name:'Более 50 км, Московская область',price:null}];
const fmt=n=>n.toLocaleString('ru-RU')+' ₽';
const seasons=[['Март — май','Первое пробуждение природы','Верба, почки и первоцветы.'],['Июнь — август','Свободная форма лета','Садовые цветы, злаки и травы.'],['Сентябрь — ноябрь','Фактура и тепло осени','Ветки с плодами, цветные листья и физалис.'],['Декабрь — февраль','Тихая выразительность зимы','Ель, пихта, туя, коряги и сухоцветы.']];
const names=['Весенняя','Летняя','Осенняя','Зимняя'];
document.querySelectorAll('[data-season]').forEach(button=>button.addEventListener('click',()=>{
 const i=Number(button.dataset.season); document.querySelectorAll('[data-season]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
 const pic=document.querySelector('#season-image');pic.className='photo p'+(8+i);pic.setAttribute('aria-label',names[i]+' композиция');
 ['label','title','description'].forEach((part,k)=>document.querySelector('#season-'+part).textContent=seasons[i][k]);
}));
const dialog=document.getElementById('order-dialog'),body=document.getElementById('dialog-body'),title=document.getElementById('dialog-title');
let state=null,trigger=null;
const option=(value,label,selected)=>'<option value="'+value+'" '+(String(value)===String(selected)?'selected':'')+'>'+label+'</option>';
const line=(label,value)=>'<div class="line"><span>'+label+'</span><strong>'+value+'</strong></div>';
const focusTitle=()=>{title.tabIndex=-1;title.focus({preventScroll:true});};
function open(kind,format,segment='',vase='own',button){
 trigger=button;state={kind,format:rates[format]?format:'M',segment,period:Number(document.querySelector('[name=period]:checked').value),quantity:1,zone:0,vase,replace:'leave',gift:Number(document.querySelector('[name=gift]:checked').value)};
 kind==='clinic'?renderClinic():kind==='gift'?renderGift():renderForm();
 dialog.showModal();focusTitle();
}
function renderClinic(){
 title.textContent='Оформление для клиники';
 body.innerHTML='<p>Перед заказом необходимо подтвердить допустимость зоны размещения, вида материалов, размера и вазы по правилам конкретного учреждения.</p><div class="alert">Это демонстрация: консультация не отправляется. Медицинская или санитарная пригодность не заявлена.</div><button class="btn primary wide" id="clinic-proceed">Посмотреть расчёт для допустимой зоны</button>';
 body.querySelector('#clinic-proceed').onclick=()=>{state.kind='subscription';state.segment='Частная клиника (допустимая зона, требует проверки)';renderForm();focusTitle();};
}
function renderGift(){
 title.textContent='Подарочный сертификат';
 body.innerHTML='<p>Электронный корпоративный сертификат, предложенный срок использования — 12 месяцев.</p><label class="control">Номинал<select id="gift-value">'+[3000,5000,10000].map(n=>option(n,fmt(n),state.gift)).join('')+'</select></label><div class="total-box" id="gift-total" aria-live="polite"></div><p class="micro">Не активирует подписку. Условия не утверждены.</p><button class="btn primary wide" id="gift-review" style="margin-top:16px">Проверить демо-заказ</button>';
 const update=()=>{state.gift=Number(body.querySelector('#gift-value').value);body.querySelector('#gift-total').innerHTML=line('Сертификат',fmt(state.gift))+'<div class="big-total line"><span>Итого</span><strong>'+fmt(state.gift)+'</strong></div>'};
 body.querySelector('#gift-value').onchange=update;update();body.querySelector('#gift-review').onclick=renderReview;
}
function calculate(){
 const r=rates[state.format],q=state.quantity,delivery=zones[state.zone].price,composition=r[state.kind]*q;
 const rent=state.vase==='rent'?r.rent*q:0,buy=state.vase==='buy'?r.buy*q:0,deposit=state.vase==='rent'?r.buy*q:0;
 const subtotal=composition+rent+buy+deposit,first=delivery===null?null:subtotal+delivery,later=state.kind==='trial'||delivery===null?null:composition+rent+delivery;
 return{composition,rent,buy,deposit,delivery,subtotal,first,later};
}
function totals(){
 const c=calculate();const next=state.kind==='subscription'&&state.vase!=='own'&&c.later!==null?line('Последующее обновление',fmt(c.later)):'';
 return line('Композиции × '+state.quantity,fmt(c.composition))+line('Доставка за поставку',c.delivery===null?'Индивидуально':fmt(c.delivery))+
 (c.rent?line('Аренда ваз',fmt(c.rent)):'')+(c.buy?line('Покупка ваз',fmt(c.buy)):'')+(c.deposit?line('Возвратный залог (однократно)',fmt(c.deposit)):'')+
 '<div class="big-total line"><span>'+(c.first===null?'Сумма без доставки':state.kind==='subscription'?'Первая поставка':'Разовый заказ')+'</span><strong>'+fmt(c.first===null?c.subtotal:c.first)+'</strong></div>'+next+(c.first===null?'<div class="alert">Полный итог неизвестен до индивидуального расчёта доставки.</div>':'');
}
function renderForm(){
 title.textContent=state.kind==='trial'?'Заказать пробный букет':'Настроить подписку';
 body.innerHTML=(state.segment?'<div class="alert">'+state.segment+'</div>':'')+'<p class="micro">Выберите параметры. Цены условные, персональные данные не нужны.</p><form id="config-form"><div class="control-grid" style="margin-top:16px">'+
 '<label class="control">Формат<select id="format">'+Object.entries(rates).map(([key,r])=>option(key,key+' — '+r.name,state.format)).join('')+'</select></label>'+
 '<label class="control">Количество (один формат)<input required type="number" min="1" max="20" step="1" id="quantity" value="'+state.quantity+'"></label>'+
 (state.kind==='subscription'?'<label class="control">Период обновления<select id="period">'+[7,14,30].map(n=>option(n,'Каждые '+n+' дней',state.period)).join('')+'</select></label>':'')+
 '<label class="control">Зона доставки<select id="zone">'+zones.map((z,i)=>option(i,z.name,state.zone)).join('')+'</select></label>'+
 '<label class="control">Ваза<select id="vase">'+[['own','Своя совместимая'],['rent','Аренда'],['buy','Покупка']].map(([id,name])=>option(id,name,state.vase)).join('')+'</select></label>'+
 (state.kind==='subscription'?'<label class="control">При следующей замене<select id="replace">'+option('leave','Оставить прежнюю',state.replace)+option('take','Передать при замене',state.replace)+'</select></label>':'')+
 '</div><div class="total-box" id="totals" aria-live="polite"></div><p class="micro">'+(state.kind==='trial'?'Разово, без подписки. При аренде — 14 дней.':'Оплата каждой поставки отдельно; без автосписаний.')+'</p><button class="btn primary wide" style="margin-top:16px" type="submit">Проверить демо-заказ</button></form>';
 const form=body.querySelector('#config-form');
 const update=()=>{state.format=body.querySelector('#format').value;const quantity=body.querySelector('#quantity'),q=Number(quantity.value);const valid=quantity.validity.valid&&Number.isInteger(q)&&q>=1&&q<=20;if(valid)state.quantity=q;quantity.setAttribute('aria-invalid',String(!valid));state.zone=Number(body.querySelector('#zone').value);state.vase=body.querySelector('#vase').value;if(state.kind==='subscription'){state.period=Number(body.querySelector('#period').value);state.replace=body.querySelector('#replace').value;}body.querySelector('#totals').innerHTML=valid?totals():'<p>Укажите целое количество композиций от 1 до 20.</p>';form.querySelector('[type=submit]').disabled=!valid;};
 form.addEventListener('input',update);form.addEventListener('change',update);form.addEventListener('submit',e=>{e.preventDefault();if(!form.reportValidity())return;update();renderReview();});update();
}
function renderReview(){
 title.textContent='Проверка демонстрационного заказа';
 const gift=state.kind==='gift',trial=state.kind==='trial',c=gift?null:calculate();
 body.innerHTML='<div class="review"><p class="summary-info">'+(gift?'Электронный B2B-сертификат.':(trial?'Разовый пробный заказ без подписки.':'Подписка каждые '+state.period+' дней.')+' Формат '+state.format+' · '+state.quantity+' шт. · '+zones[state.zone].name+'.')+'</p>'+
 (!gift&&state.kind==='subscription'?'<p>Старая композиция: '+(state.replace==='take'?'передать при следующей доставке':'оставить')+'.</p>':'')+
 '<div class="total-box">'+(gift?line('Номинал',fmt(state.gift))+'<div class="big-total line"><span>Итого</span><strong>'+fmt(state.gift)+'</strong></div>':totals())+'</div><div class="alert">'+(!gift&&c.first===null?'Для этого адреса необходим индивидуальный расчёт.':'В реальном сервисе после подтверждения наличия, адреса, графика и условий здесь будет переход к онлайн-оплате.')+' В макете оплата отключена, заказ не создаётся.</div></div><div class="dialog-actions"><button class="btn secondary" id="back-config">Изменить параметры</button><button class="btn primary" id="finish-demo">Завершить демонстрацию</button></div>';
 body.querySelector('#back-config').onclick=()=>{gift?renderGift():renderForm();focusTitle()};body.querySelector('#finish-demo').onclick=()=>{title.textContent='Демонстрация завершена';body.innerHTML='<p>Вы прошли сценарий выбора и проверки стоимости. Никаких заявок, персональных данных, заказов или платежей не создано.</p><button class="btn primary wide" id="done">Вернуться на сайт</button>';body.querySelector('#done').onclick=()=>dialog.close();focusTitle();};focusTitle();
}
document.querySelectorAll('[data-order]').forEach(button=>button.addEventListener('click',()=>open(button.dataset.order,button.dataset.format,button.dataset.segment,button.dataset.vase,button)));
document.querySelector('#close-dialog').addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{if(trigger)trigger.focus();});
