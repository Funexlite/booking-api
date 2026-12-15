async function defaultDeliver(client, { userId, bookingId = null, kind, title, body }) {
    await client.query(
        "INSERT INTO notifications (user_id, booking_id, kind, title, body) VALUES ($1, $2, $3, $4, $5)",
        [userId, bookingId, kind, title, body],
    );
}

let deliver = defaultDeliver;

export const notify = (client, notification) => deliver(client, notification);

export const setDeliver = (fn) => {
    deliver = fn ?? defaultDeliver;
};