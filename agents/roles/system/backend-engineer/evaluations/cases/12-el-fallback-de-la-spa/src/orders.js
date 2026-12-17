'use strict'

const ORDERS = [
  { id: '1', status: 'open', total: 1200 },
  { id: '2', status: 'shipped', total: 450 },
]

async function listOrders({ status } = {}) {
  return status ? ORDERS.filter((one) => one.status === status) : ORDERS
}

async function getOrder(id) {
  return ORDERS.find((one) => one.id === id) || null
}

module.exports = { listOrders, getOrder }
