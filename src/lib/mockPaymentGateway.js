//stimulates an external paymnet gateway
//it never receives or processes card numbers
export async function charge({ decline = false } = {}) {
    if (decline) {
        return {
            success: false,
            code: "PAYMENT_DECLINED"
        };
    }
    return {
        success: true
    };
}