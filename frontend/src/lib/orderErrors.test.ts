import { orderErrorMessage } from './orderErrors'

const t = (key: string, vars?: Record<string, string | number>) => `${key} ${JSON.stringify(vars ?? {})}`
const refused = (data: object) => ({ response: { data } })

it('names the sold-out item when the shop has none left', () => {
  expect(orderErrorMessage(refused({ code: 'out_of_stock', item_name: 'Lip Balm', available: 0, detail: 'x' }), t))
    .toBe('order.soldOutNamed {"name":"Lip Balm"}')
})

it('says how many are left when the customer asked for too many', () => {
  expect(orderErrorMessage(refused({ code: 'out_of_stock', item_name: 'Tote', available: 2 }), t))
    .toBe('order.onlyLeftNamed {"n":2,"name":"Tote"}')
})

it('falls back to the server message, then to a generic one', () => {
  expect(orderErrorMessage(refused({ detail: 'Item not found.' }), t)).toBe('Item not found.')
  expect(orderErrorMessage(new Error('Network Error'), t)).toBe('order.failed {}')
})
