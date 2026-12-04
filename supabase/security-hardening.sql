-- BELLA CUCINA · refuerzo de permisos para usuarios autenticados
-- Ejecutar una sola vez después de schema.sql.
-- Los empleados pueden consultar pedidos, crear pedidos y cambiar su estado.
-- Solo administradores pueden administrar productos, caja, gastos y perfiles.

-- Quitar permisos amplios heredados del esquema inicial.
revoke update, delete on public.orders from authenticated;
revoke update, delete on public.order_items from authenticated;

-- La aplicación solo necesita modificar el estado de un pedido.
grant update (status) on public.orders to authenticated;

drop policy if exists "orders authenticated update" on public.orders;
create policy "orders authenticated update status"
on public.orders
for update
to authenticated
using (true)
with check (true);

-- Los artículos solo se pueden agregar a pedidos creados por el usuario
-- autenticado o por un administrador. No se permite modificarlos ni borrarlos.
drop policy if exists "order items authenticated insert" on public.order_items;
create policy "order items insert own order or admin"
on public.order_items
for insert
to authenticated
with check (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and (o.created_by = auth.uid() or public.current_user_is_admin())
  )
);

drop policy if exists "order items admin or authenticated update" on public.order_items;

-- Asegurar que los permisos de escritura de pedidos no incluyan borrado.
grant select, insert on public.order_items to authenticated;
grant select, insert on public.orders to authenticated;

-- La política de inserción ya exige created_by = auth.uid().
-- Los datos financieros y productos siguen siendo exclusivos de administradores
-- mediante las políticas RLS definidas en schema.sql.
