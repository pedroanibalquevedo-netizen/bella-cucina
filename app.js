const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const money=n=>new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS',maximumFractionDigits:0}).format(Number(n)||0);
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const seed={products:[
{id:1,name:"Milanesa napolitana",category:"Milanesas",price:8500,cost:3900,stock:12,min:4,active:true},
{id:2,name:"Hamburguesa completa",category:"Hamburguesas",price:7200,cost:3100,stock:18,min:5,active:true},
{id:3,name:"Combo familiar",category:"Combos",price:18900,cost:9200,stock:6,min:2,active:true},
{id:4,name:"Papas fritas",category:"Guarniciones",price:3500,cost:1100,stock:20,min:5,active:true}],
orders:[],expenses:[],cash:{open:false,opening:0,openedAt:null,movements:[]},users:[{name:"Administrador",user:"admin",role:"admin"},{name:"Empleado",user:"empleado",role:"employee"}],nextOrder:1001};
let db=load(), current=null, sessionUser=null, saveQueue=Promise.resolve(), cloudChannel=null, cloudSyncTimer=null, lastCloudUpdatedAt=null, cloudRefreshBusy=false;
function load(){try{return JSON.parse(localStorage.getItem('bellaDB'))||structuredClone(seed)}catch(e){return structuredClone(seed)}}
function canonicalJSON(value){if(Array.isArray(value))return '['+value.map(canonicalJSON).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';return JSON.stringify(value)}
function save(){localStorage.setItem('bellaDB',JSON.stringify(db));render();if(sessionUser)queueCloudSave().catch(error=>{console.error('Error al sincronizar:',error);$('#offlineStatus').textContent='● Error al sincronizar';toast('No se pudo guardar en la nube. No cierres sesión todavía.')})}
async function loadCloudState(){
 const {data,error}=await supabaseClient.from('app_state').select('payload,updated_at').eq('id',1).maybeSingle();
 if(error)throw error;
 if(data&&data.payload){db=data.payload;lastCloudUpdatedAt=data.updated_at||null;localStorage.setItem('bellaDB',JSON.stringify(db))}
 else{
  const {data:created,error:insertError}=await supabaseClient.from('app_state').insert({id:1,payload:db,updated_by:sessionUser.id,updated_at:new Date().toISOString()}).select('updated_at').single();
  if(insertError)throw insertError;
  lastCloudUpdatedAt=created?.updated_at||null;
 }
}
function queueCloudSave(){
 const snapshot=JSON.parse(JSON.stringify(db));
 const userId=sessionUser?.id;
 saveQueue=saveQueue.catch(()=>{}).then(async()=>{
  if(!userId||!navigator.onLine)throw new Error('Sin conexión o sesión cerrada: los cambios siguen solo en este dispositivo.');
  const stamp=new Date().toISOString();
  const {data,error}=await supabaseClient.from('app_state').upsert({id:1,payload:snapshot,updated_by:userId,updated_at:stamp},{onConflict:'id'}).select('updated_at').single();
  if(error)throw error;
  if(!data?.updated_at)throw new Error('Supabase no confirmó la fecha de guardado.');
  lastCloudUpdatedAt=data.updated_at;
  $('#offlineStatus').textContent='● Sincronizado';
  return data;
 });
 return saveQueue;
}
async function refreshCloudState(){
 if(!sessionUser||!navigator.onLine||cloudRefreshBusy)return;
 cloudRefreshBusy=true;
 try{
  await saveQueue;
  const {data,error}=await supabaseClient.from('app_state').select('payload,updated_at').eq('id',1).maybeSingle();
  if(error)throw error;
  if(data?.payload&&data.updated_at&&data.updated_at!==lastCloudUpdatedAt){
   const remoteTime=Date.parse(data.updated_at)||0,localTime=Date.parse(lastCloudUpdatedAt||'')||0;
   if(remoteTime>localTime){db=data.payload;localStorage.setItem('bellaDB',JSON.stringify(db));lastCloudUpdatedAt=data.updated_at;render();$('#offlineStatus').textContent='● Datos actualizados';}
  }
 }catch(error){console.error('Error al actualizar desde la nube:',error);$('#offlineStatus').textContent='● Error al sincronizar'}
 finally{cloudRefreshBusy=false}
}
function subscribeCloud(){
 if(cloudChannel)supabaseClient.removeChannel(cloudChannel);
 cloudChannel=supabaseClient.channel('bella-cucina-state')
 .on('postgres_changes',{event:'*',schema:'public',table:'app_state',filter:'id=eq.1'},payload=>{
  if(payload.new&&payload.new.updated_at!==lastCloudUpdatedAt){
   db=payload.new.payload;lastCloudUpdatedAt=payload.new.updated_at||null;localStorage.setItem('bellaDB',JSON.stringify(db));render();$('#offlineStatus').textContent='● Datos actualizados';toast('Datos actualizados desde la nube')
  }
 }).subscribe();
 if(cloudSyncTimer)clearInterval(cloudSyncTimer);
 cloudSyncTimer=setInterval(refreshCloudState,5000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCloudState()});
 window.addEventListener('focus',refreshCloudState);
}
function toast(t){let el=$('#toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}
function fmtDate(d){return new Date(d).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'})}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function activateSession(user){
 sessionUser=user;
 const {data:profile,error:profileError}=await supabaseClient.from('user_profiles').select('display_name,role').eq('user_id',sessionUser.id).single();
 if(profileError)throw profileError;
 if(profile.role!=='admin')throw new Error('Esta etapa está habilitada para administradores. El acceso de empleados se incorporará después.');
 current='admin';
 await loadCloudState();
 $('#login').classList.add('hidden');$('#app').classList.remove('hidden');
 $('#userLabel').textContent=profile.display_name||sessionUser.email;
 $$('.admin-only').forEach(x=>x.classList.remove('hidden'));
 $('#offlineStatus').textContent='● Conectado a la nube';
 subscribeCloud();showPage('dashboard');
}
async function login(){
 $('#loginError').textContent='';
 const email=$('#loginEmail').value.trim(),password=$('#loginPass').value;
 if(!email||!password){$('#loginError').textContent='Ingresá tu correo y contraseña.';return}
 $('#loginBtn').disabled=true;$('#loginBtn').textContent='Ingresando…';
 try{
  const {data,error}=await supabaseClient.auth.signInWithPassword({email,password});
  if(error)throw error;
  await activateSession(data.user);
 }catch(error){
  console.error(error);$('#loginError').textContent=error.message||'No se pudo iniciar sesión.';
  current=null;sessionUser=null;
 }finally{$('#loginBtn').disabled=false;$('#loginBtn').textContent='Ingresar'}
}
$('#loginBtn').onclick=login;$('#loginPass').addEventListener('keydown',e=>{if(e.key==='Enter')login()});
$('#logoutBtn').onclick=async()=>{
 const button=$('#logoutBtn');button.disabled=true;
 try{
  if(!navigator.onLine)throw new Error('No hay conexión. Conectate a internet antes de cerrar sesión para asegurar la sincronización.');
  await queueCloudSave();
  // queueCloudSave espera la confirmación del UPSERT en la nube; no hace falta una segunda lectura que puede fallar por latencia.
  if(cloudSyncTimer){clearInterval(cloudSyncTimer);cloudSyncTimer=null}
  if(cloudChannel){await supabaseClient.removeChannel(cloudChannel);cloudChannel=null}
  const {error:signOutError}=await supabaseClient.auth.signOut();
  if(signOutError)throw signOutError;
  current=null;sessionUser=null;lastCloudUpdatedAt=null;
  $('#app').classList.add('hidden');$('#login').classList.remove('hidden');$('#loginPass').value='';
  $('#loginError').textContent='Sesión cerrada correctamente.';
 }catch(error){console.error('No se pudo cerrar sesión con respaldo confirmado:',error);toast(error.message||'No se pudo confirmar el guardado.');}
 finally{button.disabled=false}
};
function showPage(p){$$('.page').forEach(x=>x.classList.remove('active'));$('#page-'+p).classList.add('active');$$('.nav-btn').forEach(x=>x.classList.toggle('active',x.dataset.page===p));$('#pageTitle').textContent=({dashboard:'Resumen del negocio',orders:'Pedidos',products:'Productos',stock:'Inventario',cash:'Caja',expenses:'Gastos',reports:'Reportes',users:'Usuarios'})[p];render()}
$$('#nav .nav-btn').forEach(b=>b.onclick=()=>showPage(b.dataset.page));$$('[data-go]').forEach(b=>b.onclick=()=>showPage(b.dataset.go));
function modal(title,html,onSave){$('#modalTitle').textContent=title;$('#modalBody').innerHTML=html;$('#modal').classList.remove('hidden');$('#modalClose').onclick=closeModal;$('#modalCancel')?.addEventListener('click',closeModal);$('#modalSave')?.addEventListener('click',()=>{if(onSave()!==false)closeModal()})}
function closeModal(){$('#modal').classList.add('hidden')}
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});
function productOptions(){return db.products.filter(p=>p.active).map(p=>`<option value="${p.id}">${esc(p.name)} — ${money(p.price)} (stock: ${p.stock})</option>`).join('')}
function addOrder(){let lines=[];modal('Nuevo pedido',`<div class="form-grid">
<label>Cliente<input id="oClient" placeholder="Nombre del cliente"></label><label>Teléfono<input id="oPhone" placeholder="Teléfono"></label>
<label>Canal<select id="oChannel"><option>Mostrador</option><option>WhatsApp</option><option>Delivery</option></select></label><label>Forma de pago<select id="oPay"><option>Efectivo</option><option>Transferencia</option><option>Débito</option><option>Crédito</option><option>Pendiente</option></select></label>
<label class="full">Dirección de entrega<input id="oAddress" placeholder="Solo si es delivery"></label>
<label class="full">Producto<select id="oProduct">${productOptions()}</select></label><label>Cantidad<input id="oQty" type="number" min="1" value="1"></label><div style="align-self:end"><button id="addLine" class="secondary">Agregar producto</button></div>
<div class="full" id="lineList"><p class="muted">Todavía no agregaste productos.</p></div><label class="full">Observaciones<textarea id="oNotes" style="width:100%;padding:10px;border:1px solid #dfe4de;border-radius:8px" placeholder="Aclaraciones para cocina"></textarea></label></div><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Crear pedido</button></div>`,()=>{if(!lines.length){toast('Agregá al menos un producto');return false}let total=lines.reduce((s,l)=>s+l.price*l.qty,0);let order={id:db.nextOrder++,client:$('#oClient').value||'Consumidor final',phone:$('#oPhone').value,channel:$('#oChannel').value,pay:$('#oPay').value,address:$('#oAddress').value,notes:$('#oNotes').value,lines,total,status:'Pendiente',date:new Date().toISOString(),by:current};db.orders.unshift(order);save();toast('Pedido creado #'+order.id)});
$('#addLine').onclick=()=>{let p=db.products.find(x=>x.id==$('#oProduct').value),q=Math.max(1,Number($('#oQty').value));if(!p)return;let existing=lines.find(x=>x.productId===p.id);if(existing)existing.qty+=q;else lines.push({productId:p.id,name:p.name,price:p.price,cost:p.cost,qty:q});$('#lineList').innerHTML=lines.map(l=>`<div class="user-row"><span>${esc(l.name)} × ${l.qty}</span><b>${money(l.price*l.qty)}</b></div>`).join('');};
}
$('#newOrderBtn').onclick=addOrder;

function editOrder(id){
 const o=db.orders.find(x=>x.id===id);if(!o||['Entregado','Cancelado'].includes(o.status)){toast('Solo se pueden editar pedidos pendientes, en preparación o listos.');return}
 let lines=o.lines.map(x=>({...x}));
 const draw=()=>{$('#editLines').innerHTML=lines.map((x,i)=>'<div class="user-row">'+esc(x.name)+' × '+x.qty+' <button class="action" data-del="'+i+'">Quitar</button></div>').join('')||'<p class="muted">Sin productos</p>';$$('[data-del]').forEach(b=>b.onclick=()=>{lines.splice(+b.dataset.del,1);draw()})};
 const opts=['Mostrador','WhatsApp','Delivery'].map(x=>'<option '+(o.channel===x?'selected':'')+'>'+x+'</option>').join('');
 const pays=['Efectivo','Transferencia','Débito','Crédito','Pendiente'].map(x=>'<option '+(o.pay===x?'selected':'')+'>'+x+'</option>').join('');
 modal('Editar pedido #'+id,'<label>Cliente<input id="ec" value="'+esc(o.client)+'"></label><label>Teléfono<input id="ep" value="'+esc(o.phone||'')+'"></label><label>Canal<select id="ech">'+opts+'</select></label><label>Pago<select id="epa">'+pays+'</select></label><label>Dirección<input id="ead" value="'+esc(o.address||'')+'"></label><label>Agregar producto<select id="eprod">'+productOptions()+'</select></label><label>Cantidad<input id="eqty" type="number" min="1" value="1"></label><button type="button" id="eadd" class="secondary">Agregar producto</button><div id="editLines"></div><label>Observaciones<textarea id="enotes">'+esc(o.notes||'')+'</textarea></label><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Guardar cambios</button></div>',()=>{
 if(!lines.length){toast('El pedido debe tener al menos un producto');return false}
 o.client=$('#ec').value.trim()||'Consumidor final';o.phone=$('#ep').value;o.channel=$('#ech').value;o.pay=$('#epa').value;o.address=$('#ead').value;o.notes=$('#enotes').value;o.lines=lines;o.total=lines.reduce((s,x)=>s+x.price*x.qty,0);save();toast('Pedido actualizado')
 });
 draw();
 $('#eadd').onclick=()=>{const p=db.products.find(x=>x.id===Number($('#eprod').value));if(!p)return;const qty=Math.max(1,Number($('#eqty').value)||1),line=lines.find(x=>x.productId===p.id);if(line)line.qty+=qty;else lines.push({productId:p.id,name:p.name,price:p.price,cost:p.cost,qty});draw()};
}

function updateStatus(id,status){
let o=db.orders.find(x=>x.id===id);if(!o)return;
const wasDelivered=o.status==='Entregado',willDeliver=status==='Entregado';
if(willDeliver&&!wasDelivered&&o.pay==='Efectivo'&&!db.cash.open){toast('Abrí la caja antes de entregar un pedido abonado en efectivo');return}
if(willDeliver&&!wasDelivered&&!o.stockDeducted){
 for(let l of o.lines){let p=db.products.find(x=>x.id===l.productId);if(p&&p.stock<l.qty){toast('Stock insuficiente: '+p.name);return}}
 for(let l of o.lines){let p=db.products.find(x=>x.id===l.productId);if(p)p.stock-=l.qty}
 o.stockDeducted=true;
 if(o.pay==='Efectivo')db.cash.movements.push({date:new Date().toISOString(),type:'Ingreso',detail:'Pedido #'+id+' · Efectivo',amount:o.total});
}
if(wasDelivered&&!willDeliver&&o.stockDeducted){
 for(let l of o.lines){let p=db.products.find(x=>x.id===l.productId);if(p)p.stock+=l.qty}
 o.stockDeducted=false;
 if(o.pay==='Efectivo'&&db.cash.open)db.cash.movements.push({date:new Date().toISOString(),type:'Egreso',detail:'Reversión pedido #'+id,amount:o.total});
}
o.status=status;save();toast('Pedido actualizado');
}
function orderRows(list){if(!list.length)return '<p class="muted">Todavía no hay pedidos registrados.</p>';return `<table><thead><tr><th>N° / Fecha</th><th>Cliente</th><th>Canal</th><th>Total</th><th>Estado</th><th>Acción</th></tr></thead><tbody>${list.map(o=>`<tr><td><b>#${o.id}</b><br><small>${fmtDate(o.date)}</small></td><td>${esc(o.client)}</td><td>${esc(o.channel)}</td><td>${money(o.total)}</td><td><span class="pill ${o.status==='Pendiente'?'warn':o.status==='Cancelado'?'red':''}">${o.status}</span></td><td>${!["Entregado","Cancelado"].includes(o.status)?`<button class="action" data-order-edit="${o.id}">Editar</button>`:""}<select class="action status-select" data-id="${o.id}">${['Pendiente','Preparando','Listo','Entregado','Cancelado'].map(s=>`<option ${o.status===s?'selected':''}>${s}</option>`).join('')}</select><button class="action" data-ticket="${o.id}">Ticket</button></td></tr>`).join('')}</tbody></table>`}
function renderOrders(){let q=($('#orderSearch')?.value||'').toLowerCase(),f=$('#orderFilter')?.value||'';let arr=db.orders.filter(o=>(!f||o.status===f)&&(`${o.id} ${o.client}`.toLowerCase().includes(q)));$('#ordersTable').innerHTML=orderRows(arr);$$('.status-select').forEach(s=>s.onchange=()=>updateStatus(Number(s.dataset.id),s.value));$$('[data-order-edit]').forEach(b=>b.onclick=()=>editOrder(Number(b.dataset.orderEdit)));$$('[data-ticket]').forEach(b=>b.onclick=()=>ticket(Number(b.dataset.ticket)))}
$('#orderSearch').oninput=renderOrders;$('#orderFilter').onchange=renderOrders;
function ticket(id){
 let o=db.orders.find(x=>x.id===id);if(!o)return;
 let w=window.open('','_blank','width=380,height=650');
 if(!w){toast('Permití ventanas emergentes para imprimir');return}
 w.document.write(`<html><head><title>Pedido ${id}</title><style>
 @page{margin:10mm}
 *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
 body{font:14px monospace;padding:15px;position:relative;background:#fff}
 body::before{content:"";position:fixed;inset:0;background-image:url('./logo-bella-cucina.jpg');background-repeat:no-repeat;background-position:center;background-size:75% auto;opacity:.09;z-index:0;pointer-events:none}
 body>*{position:relative;z-index:1}
 h2{text-align:center}hr{border:0;border-top:1px dashed}
 </style></head><body><h2>BELLA CUCINA</h2><center>Pedido #${o.id}<br>${fmtDate(o.date)}</center><hr>Cliente: ${esc(o.client)}<br>Canal: ${esc(o.channel)}<br>${esc(o.address)}<hr>${o.lines.map(l=>`${l.qty} x ${esc(l.name)}<br>${money(l.price*l.qty)}<br>`).join('')}<hr><b>TOTAL: ${money(o.total)}</b><p>Pago: ${esc(o.pay)}</p><p>${esc(o.notes)}</p><hr><center>¡Gracias por tu compra!</center><script>window.print()<\\/script></body></html>`);
 w.document.close()
}
function productForm(p){modal(p?'Editar producto':'Nuevo producto',`<div class="form-grid"><label class="full">Nombre<input id="pName" value="${esc(p?.name||'')}"></label><label>Categoría<input id="pCat" value="${esc(p?.category||'')}"></label><label>Precio de venta ($)<input id="pPrice" type="number" min="0" value="${p?.price||''}"></label><label>Costo estimado ($)<input id="pCost" type="number" min="0" value="${p?.cost||''}"></label><label>Stock actual<input id="pStock" type="number" min="0" value="${p?.stock??0}"></label><label>Stock mínimo<input id="pMin" type="number" min="0" value="${p?.min??2}"></label></div><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Guardar</button></div>`,()=>{let name=$('#pName').value.trim();if(!name){toast('Ingresá un nombre');return false}let data={name,category:$('#pCat').value,price:+$('#pPrice').value,cost:+$('#pCost').value,stock:+$('#pStock').value,min:+$('#pMin').value,active:true};if(p)Object.assign(p,data);else db.products.push({id:Date.now(),...data});save();toast('Producto guardado')})}
$('#addProductBtn').onclick=()=>productForm();function renderProducts(){let arr=db.products;$('#productsTable').innerHTML=`<table><thead><tr><th>Producto</th><th>Categoría</th><th>Precio</th><th>Costo</th><th>Margen unitario</th><th>Acción</th></tr></thead><tbody>${arr.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.category)}</td><td>${money(p.price)}</td><td>${money(p.cost)}</td><td>${money(p.price-p.cost)}</td><td><button class="action" data-edit="${p.id}">Editar</button><button class="action" data-remove="${p.id}">Desactivar</button></td></tr>`).join('')}</tbody></table>`;$$('[data-edit]').forEach(b=>b.onclick=()=>productForm(db.products.find(p=>p.id==b.dataset.edit)));$$('[data-remove]').forEach(b=>b.onclick=()=>{let p=db.products.find(p=>p.id==b.dataset.remove);if(confirm('¿Desactivar '+p.name+'?')){p.active=false;save()}})}
function renderStock(){$('#stockTable').innerHTML=`<table><thead><tr><th>Producto</th><th>Stock</th><th>Mínimo</th><th>Estado</th></tr></thead><tbody>${db.products.filter(p=>p.active).map(p=>`<tr><td>${esc(p.name)}</td><td><b>${p.stock}</b></td><td>${p.min}</td><td><span class="pill ${p.stock<=p.min?'warn':''}">${p.stock<=p.min?'Reponer':'Disponible'}</span></td></tr>`).join('')}</tbody></table>`}
$('#stockAdjustBtn').onclick=()=>modal('Ajustar inventario',`<label>Producto<select id="sProd">${productOptions()}</select></label><label>Nuevo stock<input id="sQty" type="number" min="0"></label><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Guardar ajuste</button></div>`,()=>{let p=db.products.find(x=>x.id==$('#sProd').value);p.stock=Math.max(0,+$('#sQty').value);save();toast('Stock actualizado')});
function openCash(){if(db.cash.open){toast('La caja ya está abierta');return}modal('Abrir caja',`<label>Dinero inicial en efectivo ($)<input id="cashStart" type="number" min="0" value="0"></label><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Abrir caja</button></div>`,()=>{db.cash.open=true;db.cash.opening=+$('#cashStart').value;db.cash.openedAt=new Date().toISOString();db.cash.movements.push({date:db.cash.openedAt,type:'Apertura',detail:'Fondo inicial',amount:db.cash.opening});save();toast('Caja abierta')})}
function closeCash(){if(!db.cash.open){toast('La caja ya está cerrada');return}let expected=db.cash.opening+db.cash.movements.filter(m=>m.type==='Ingreso').reduce((a,m)=>a+m.amount,0)-db.cash.movements.filter(m=>m.type==='Egreso').reduce((a,m)=>a+m.amount,0);modal('Cerrar caja',`<p>Efectivo esperado: <b>${money(expected)}</b></p><label>Efectivo contado ($)<input id="cashCount" type="number" min="0"></label><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Confirmar cierre</button></div>`,()=>{let counted=+$('#cashCount').value;db.cash.movements.push({date:new Date().toISOString(),type:'Cierre',detail:'Contado: '+money(counted)+' · Diferencia: '+money(counted-expected),amount:counted});db.cash.open=false;save();toast('Caja cerrada')})}
$('#openCashBtn').onclick=openCash;$('#closeCashBtn').onclick=closeCash;
function renderCash(){let c=db.cash,expected=c.opening+c.movements.filter(m=>m.type==='Ingreso').reduce((a,m)=>a+m.amount,0)-c.movements.filter(m=>m.type==='Egreso').reduce((a,m)=>a+m.amount,0);$('#cashState').textContent=c.open?'Abierta':'Cerrada';$('#cashSince').textContent=c.open?'Desde '+fmtDate(c.openedAt):'Sin apertura';$('#cashExpected').textContent=money(expected);$('#cashTable').innerHTML=c.movements.length?`<table><thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th>Importe</th></tr></thead><tbody>${[...c.movements].reverse().map(m=>`<tr><td>${fmtDate(m.date)}</td><td>${m.type}</td><td>${esc(m.detail)}</td><td>${money(m.amount)}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">Sin movimientos todavía.</p>'}
function addExpense(){modal('Registrar gasto',`<label>Concepto<input id="eName" placeholder="Ej. compra de bebidas"></label><div class="form-grid"><label>Categoría<select id="eCat"><option>Mercadería</option><option>Servicios</option><option>Delivery</option><option>Sueldos</option><option>Alquiler</option><option>Otros</option></select></label><label>Importe ($)<input id="eAmount" type="number" min="1"></label></div><label>Forma de pago<select id="ePay"><option>Efectivo</option><option>Transferencia</option><option>Débito</option></select></label><div class="modal-actions"><button id="modalCancel" class="secondary">Cancelar</button><button id="modalSave" class="primary">Guardar gasto</button></div>`,()=>{let amount=+$('#eAmount').value;if(amount<=0){toast('Ingresá un importe válido');return false}let e={name:$('#eName').value||'Gasto',category:$('#eCat').value,amount,pay:$('#ePay').value,date:new Date().toISOString()};db.expenses.unshift(e);if(db.cash.open&&e.pay==='Efectivo')db.cash.movements.push({date:e.date,type:'Egreso',detail:e.name,amount});save();toast('Gasto registrado')})}
$('#addExpenseBtn').onclick=addExpense;function renderExpenses(){$('#expensesTable').innerHTML=db.expenses.length?`<table><thead><tr><th>Fecha</th><th>Concepto</th><th>Categoría</th><th>Pago</th><th>Importe</th></tr></thead><tbody>${db.expenses.map(e=>`<tr><td>${fmtDate(e.date)}</td><td>${esc(e.name)}</td><td>${e.category}</td><td>${e.pay}</td><td>${money(e.amount)}</td></tr>`).join('')}</tbody></table>`:'<p class="muted">No hay gastos registrados.</p>'}
function renderReports(){let delivered=db.orders.filter(o=>o.status==='Entregado'),sales=delivered.reduce((a,o)=>a+o.total,0),costs=delivered.reduce((a,o)=>a+o.lines.reduce((s,l)=>s+l.cost*l.qty,0),0),expenses=db.expenses.reduce((a,e)=>a+e.amount,0);$('#rSales').textContent=money(sales);$('#rCosts').textContent=money(costs);$('#rExpenses').textContent=money(expenses);$('#rProfit').textContent=money(sales-costs-expenses);$('#profitTable').innerHTML=`<table><thead><tr><th>Producto</th><th>Precio</th><th>Costo</th><th>Margen</th><th>Margen %</th></tr></thead><tbody>${db.products.map(p=>`<tr><td>${esc(p.name)}</td><td>${money(p.price)}</td><td>${money(p.cost)}</td><td>${money(p.price-p.cost)}</td><td>${p.price?Math.round((p.price-p.cost)/p.price*100):0}%</td></tr>`).join('')}</tbody></table>`}
let backupObjectUrl=null;
function downloadLocalBackup(){
 try{
  // El respaldo se construye con los datos locales actuales sin cerrar sesión ni modificar la nube.
  const payload={app:'BELLA CUCINA',formatVersion:1,exportedAt:new Date().toISOString(),data:db};
  const json=JSON.stringify(payload,null,2);
  const filename='bella-cucina-respaldo-'+today()+'.json';
  const blob=new Blob([json],{type:'application/json;charset=utf-8'});
  if(backupObjectUrl)URL.revokeObjectURL(backupObjectUrl);
  backupObjectUrl=URL.createObjectURL(blob);
  const links=[$('#backupDownloadLink'),$('#backupDownloadLinkSide')].filter(Boolean);
  links.forEach(link=>{
   link.href=backupObjectUrl;
   link.download=filename;
   link.textContent='TOCÁ ACÁ PARA GUARDAR TU RESPALDO';
   link.classList.remove('hidden');
   link.style.display='block';
   link.setAttribute('aria-label','Guardar respaldo de BELLA CUCINA');
  });
  toast('Respaldo preparado. Tocá el enlace que apareció para guardarlo.');
 }catch(error){
  console.error('Error preparando respaldo',error);
  alert('No se pudo preparar el respaldo: '+(error.message||error));
 }
}
$('#backupBtn').onclick=downloadLocalBackup;$('#preLoginBackupBtn').onclick=downloadLocalBackup;

async function resetBusinessData(){
 const button=$('#resetBusinessBtn');
 if(!sessionUser||current!=='admin'){toast('Solo un administrador puede reiniciar los datos.');return}
 if(!navigator.onLine){toast('Conectate a internet antes de reiniciar los datos.');return}
 const accepted=confirm('¿Reiniciar BELLA CUCINA? Se borrarán TODOS los pedidos, gastos y movimientos/cierres de caja. Se conservarán todos los productos y su stock, precios y costos, y también los usuarios. Esta acción no se puede deshacer.');
 if(!accepted)return;
 button.disabled=true;button.textContent='Reiniciando…';
 const previous=JSON.parse(JSON.stringify(db));
 try{
  await saveQueue;
  db.orders=[];
  db.expenses=[];
  db.cash={open:false,opening:0,openedAt:null,movements:[]};
  db.nextOrder=1001;
  localStorage.setItem('bellaDB',JSON.stringify(db));
  render();
  await queueCloudSave();
  toast('Reinicio confirmado y sincronizado. Los productos quedaron intactos.');
 }catch(error){
  db=previous;
  localStorage.setItem('bellaDB',JSON.stringify(db));
  render();
  console.error('No se pudo completar el reinicio:',error);
  toast('No se pudo confirmar el reinicio. Los datos anteriores se conservaron.');
 }finally{
  button.disabled=false;button.textContent='Reiniciar pedidos y caja';
 }
}
$('#resetBusinessBtn').onclick=resetBusinessData;

$('#exportBtn').onclick=()=>{let rows=[['Producto','Precio','Costo','Margen'],...db.products.map(p=>[p.name,p.price,p.cost,p.price-p.cost])];let csv=rows.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(';')).join('\n');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='bella-cucina-rentabilidad.csv';a.click();URL.revokeObjectURL(a.href)};
function renderDashboard(){let d=today(),del=db.orders.filter(o=>o.status==='Entregado'&&o.date.slice(0,10)===d),sales=del.reduce((a,o)=>a+o.total,0),expenses=db.expenses.filter(e=>e.date.slice(0,10)===d).reduce((a,e)=>a+e.amount,0);$('#dSales').textContent=money(sales);$('#dActive').textContent=db.orders.filter(o=>['Pendiente','Preparando','Listo'].includes(o.status)).length;$('#dExpenses').textContent=money(expenses);$('#dLow').textContent=db.products.filter(p=>p.active&&p.stock<=p.min).length;$('#recentOrders').innerHTML=orderRows(db.orders.slice(0,5))}
function render(){if(!current)return;renderDashboard();renderOrders();renderProducts();renderStock();renderCash();renderExpenses();renderReports()}
$('#today').textContent=new Date().toLocaleDateString('es-AR',{weekday:'short',day:'numeric',month:'short'});$('#offlineStatus').textContent=navigator.onLine?'● Esperando inicio de sesión':'● Sin conexión · cambios locales';
window.addEventListener('online',()=>{if(sessionUser)queueCloudSave();else $('#offlineStatus').textContent='● Conectado'});
window.addEventListener('offline',()=>$('#offlineStatus').textContent='● Sin conexión · cambios locales');
if('serviceWorker'in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').then(registration=>registration.update()).catch(error=>console.warn('No se pudo actualizar el service worker:',error));

// Recuperar automáticamente la sesión guardada cuando se actualiza o reabre la aplicación.
(async()=>{
 try{
  const {data,error}=await supabaseClient.auth.getSession();
  if(error)throw error;
  if(data.session?.user){
   $('#loginBtn').disabled=true;$('#loginBtn').textContent='Recuperando sesión…';
   await activateSession(data.session.user);
  }
 }catch(error){
  console.error('No se pudo recuperar la sesión:',error);
  $('#loginError').textContent='No se pudo recuperar la sesión. Revisá la conexión e ingresá nuevamente.';
 }finally{
  $('#loginBtn').disabled=false;$('#loginBtn').textContent='Ingresar';
 }
})();
