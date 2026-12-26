# Checkout

Proyecto de compra de un producto con tarjeta: se elige el producto, se llenan los datos de pago y entrega, se paga en una pasarela de pruebas (sandbox) y se sigue la transacción hasta su estado final.

| Producto | Resumen del pedido |
|---|---|
| ![Página del producto con precio, existencias y botón de compra](docs/producto.jpg) | ![Resumen con precio, tarifa base, envío y total](docs/resumen.jpg) |

## Qué hace

- Muestra un producto con su precio y existencias.
- Valida la tarjeta (Luhn, vencimiento, CVV y marca) y los datos de entrega.
- Envía la tarjeta directamente del navegador a la pasarela. Al backend solo llega un token.
- Calcula el total en el servidor: producto, tarifa base y envío.
- Recibe el resultado por webhook firmado. Si el webhook no llega, consulta el estado en la pasarela.
- Descuenta una unidad del inventario cuando el pago queda aprobado.

## Stack

- **Backend:** NestJS 11, TypeScript, TypeORM, PostgreSQL 16, Swagger
- **Frontend:** React 18, TypeScript, Redux Toolkit, redux-persist, Tailwind CSS, Vite
- **Pruebas:** Jest, Supertest y React Testing Library

## Arquitectura

El backend usa arquitectura hexagonal. Cada módulo (`products`, `customers`, `deliveries`, `transactions`, `payments`) separa sus capas; `payments` solo aporta el puerto de la pasarela y su adaptador, sin casos de uso propios.

- `domain/`: entidades, reglas y puertos (interfaces de repositorios y de la pasarela).
- `application/`: un caso de uso por operación.
- `infrastructure/`: controladores, DTO, repositorios TypeORM y el cliente HTTP de la pasarela.

```mermaid
sequenceDiagram
    participant W as Frontend
    participant P as Pasarela (sandbox)
    participant A as API
    participant D as PostgreSQL
    W->>A: POST /customers y /deliveries
    W->>P: Tokeniza la tarjeta
    P-->>W: Token
    W->>A: POST /transactions
    A->>D: Guarda la transacción en PENDING
    W->>A: POST /transactions/:id/confirm (token)
    A->>P: Pago firmado
    P-->>A: Webhook firmado con el resultado
    A->>D: Cambia el estado y descuenta inventario
    loop Mientras siga en PENDING
        W->>A: GET /transactions/:id
        A->>P: Consulta el estado
    end
```

### Decisiones de diseño

- **Una transacción se resuelve una sola vez.** El webhook y la consulta de estado pueden llegar al mismo tiempo. El cambio de estado es un `UPDATE` que solo aplica si la fila sigue en `PENDING`; solo la petición que lo logra descuenta inventario. El descuento también lo hace la base de datos, para no perder ventas simultáneas.
- **Consulta a la pasarela como respaldo.** Si no hay un webhook registrado, `GET /transactions/:id` pregunta el estado a la pasarela y usa la misma lógica que el webhook.
- **Errores esperados como valores.** Los casos de uso devuelven `Result<T, E>` (`PRODUCT_NOT_FOUND`, `INSUFFICIENT_STOCK`…). El controlador los traduce a códigos HTTP y las excepciones quedan para fallas inesperadas.
- **Los datos de la tarjeta no se guardan.** El progreso de la compra se conserva en `localStorage`, pero número, vencimiento y CVV se quitan antes de escribir.

## Cómo correrlo

Necesitas Node.js 24 y Docker (o un PostgreSQL 16 propio).

```bash
docker compose up -d          # PostgreSQL en el puerto 5432

cd backend
cp .env.example .env
npm ci
npm run start:dev             # http://localhost:3000, Swagger en /docs
```

En otra terminal:

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev                   # http://localhost:5173
```

El backend crea las tablas y cinco productos en el primer arranque. Con los valores de ejemplo se puede recorrer la compra hasta el resumen. Para pagar hacen falta credenciales sandbox de la pasarela en los dos archivos `.env`.

## Pruebas

```bash
# backend
npm run test:cov
docker compose exec postgres createdb -U postgres checkout_test   # una sola vez
npm run test:e2e

# frontend
npm run test:coverage
```

| Suite | Pruebas | Cobertura de líneas | Cobertura de ramas |
|---|---|---|---|
| Backend, unitarias | 128 | 100 % | 84 % |
| Backend, e2e con PostgreSQL | 20 | | |
| Frontend | 116 | 99,6 % | 100 % |

Las pruebas e2e reemplazan la pasarela por un doble y vacían la base `checkout_test` en cada corrida. Cubren firma inválida, eventos repetidos y aprobaciones simultáneas. La cobertura del backend no incluye módulos, entidades de TypeORM, `main.ts` ni los datos iniciales.

GitHub Actions corre lint, compilación y pruebas de los dos proyectos en cada push a `main` y en cada pull request.

## API

| Método | Ruta | Uso |
|---|---|---|
| GET | `/products`, `/products/:id` | Consultar productos |
| POST | `/customers` | Registrar el cliente |
| POST | `/deliveries` | Registrar la entrega y calcular el envío |
| POST | `/transactions` | Crear la transacción en `PENDING` |
| POST | `/transactions/:id/confirm` | Enviar el pago con el token de la tarjeta |
| GET | `/transactions/:id` | Consultar el estado |
| POST | `/webhooks/payment-gateway` | Recibir el resultado de la pasarela |

La especificación está en [`docs/openapi.json`](docs/openapi.json) y hay una colección lista para importar en [`postman/`](postman/checkout-api.postman_collection.json).

## Seguridad

- Firma del webhook verificada con comparación en tiempo constante. Sin secreto configurado, se rechazan todos los eventos.
- `helmet`, CORS limitado a un origen y límite de peticiones por IP.
- DTO validados; los campos desconocidos se rechazan, salvo en el webhook, donde la pasarela puede enviar datos adicionales.

## Despliegue

El backend tiene [`Dockerfile`](backend/Dockerfile). Se desplegó en AWS con EC2, RDS, S3 y CloudFront; la API no está en línea ahora, así que la forma de probarlo es local. [`scripts/deploy-frontend.sh`](scripts/deploy-frontend.sh) compila el frontend y lo publica en S3 y CloudFront.

## Alcance

- La interfaz vende un producto a la vez, el primero del catálogo, y no maneja cuentas de usuario.
- El inventario se descuenta al aprobar el pago; no se reserva antes.
- El costo de envío sale de una tabla fija por región.
- El esquema se crea con `synchronize` de TypeORM, sin migraciones.
