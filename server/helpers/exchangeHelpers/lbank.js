const axiosHelper = require("../axiosHelper");
const baseURL = "https://openapi.lbank.com";
const crypto = require("crypto");

const logger = global.logger || console;

function getTimestampNs() {
  return (BigInt(Date.now()) * 1000000n).toString();
}

function newNonce() {
  return crypto.randomBytes(16).toString("hex");
}

function canonicalQueryString(params) {
  if (!params || typeof params !== "object") {
    return "";
  }
  const pairs = [];
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      pairs.push([String(key), String(value)]);
    }
  }
  pairs.sort((a, b) => {
    if (a[0] !== b[0]) {
      return a[0] < b[0] ? -1 : 1;
    }
    if (a[1] !== b[1]) {
      return a[1] < b[1] ? -1 : 1;
    }
    return 0;
  });
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

function signPayload(payload, apiSecret) {
  if (typeof apiSecret === "string" && apiSecret.includes("-----BEGIN")) {
    return crypto
      .createSign("RSA-SHA256")
      .update(payload, "utf8")
      .sign(apiSecret, "base64");
  }
  return crypto
    .createHmac("sha256", apiSecret)
    .update(payload, "utf8")
    .digest("hex");
}

function makeV3GET(path, params, apiKey, apiSecret) {
  const queryString = canonicalQueryString(params);
  const timestamp = getTimestampNs();
  const nonce = newNonce();
  const payload = ["GET", path, queryString, "", timestamp, nonce].join("\n");
  const signature = signPayload(payload, apiSecret);

  const headers = {
    "Content-Type": "application/json",
    "ex-api-key": apiKey,
    "ex-timestamp": timestamp,
    "ex-nonce": nonce,
    "ex-signature": signature,
    "ex-client-type": "API",
  };

  const url = queryString
    ? `${baseURL}${path}?${queryString}`
    : `${baseURL}${path}`;

  return { url, headers };
}

function makeV3POST(path, bodyObj, apiKey, apiSecret) {
  const rawJsonBody = JSON.stringify(bodyObj || {});
  const bodyHash = crypto
    .createHash("sha256")
    .update(rawJsonBody, "utf8")
    .digest("hex");
  const timestamp = getTimestampNs();
  const nonce = newNonce();
  const payload = ["POST", path, "", bodyHash, timestamp, nonce].join("\n");
  const signature = signPayload(payload, apiSecret);

  const headers = {
    "Content-Type": "application/json",
    "ex-api-key": apiKey,
    "ex-timestamp": timestamp,
    "ex-nonce": nonce,
    "ex-signature": signature,
    "ex-client-type": "API",
  };

  const url = `${baseURL}${path}`;

  return { url, headers, rawJsonBody };
}

function makeV3PublicPOST(path, bodyObj) {
  const rawJsonBody = JSON.stringify(bodyObj || {});
  const timestamp = getTimestampNs();

  const headers = {
    "Content-Type": "application/json",
    "ex-timestamp": timestamp,
  };

  const url = `${baseURL}${path}`;

  return { url, headers, rawJsonBody };
}

module.exports = {
  orderBook: async (pair) => {
    try {
      const body = {
        category: "spot",
        symbol: convertPairForExchange(pair),
        depth: 20,
      };
      const { url, headers, rawJsonBody } = makeV3PublicPOST(
        "/api/v3/market/depth",
        body
      );
      const config = {
        url,
        headers,
        data: rawJsonBody,
      };
      const orderBookData = await axiosHelper.makePOSTHeaderRequest(config);
      const data =
        (orderBookData.data && orderBookData.data.data) || {};
      const normalizeLevels = (levels) =>
        Array.isArray(levels)
          ? levels.map((lvl) =>
              Array.isArray(lvl)
                ? [lvl[0], lvl[1]]
                : [lvl.price, lvl.quantity]
            )
          : [];
      return {
        bids: normalizeLevels(data.bids),
        asks: normalizeLevels(data.asks),
      };
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_orderBook_error : `, error.response.data);
      } else {
        logger.error(`lbank_orderBook_error : `, error.message || error);
      }
      return { asks: [], bids: [] };
    }
  },

  placeOrder: async (reqData) => {
    try {
      const apiKey = reqData.apiKey;
      const apiSecret = reqData.apiSecret;
      const symbol = convertPairForExchange(reqData.pair);
      const side = reqData.type.toUpperCase();
      const price = reqData.price.toString();
      const qty = reqData.amount.toString();

      const body = {
        category: "spot",
        symbol,
        side,
        orderType: "Limit",
        qty,
        price,
        timeInForce: "GTC",
      };

      const { url, headers, rawJsonBody } = makeV3POST(
        "/api/v3/order/create",
        body,
        apiKey,
        apiSecret
      );
      const config = {
        url,
        headers,
        data: rawJsonBody,
      };
      const responseData = await axiosHelper.makePOSTHeaderRequest(config);
      return responseData.data;
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_placeOrder_error : `, error.response.data);
      } else {
        logger.error(`lbank_placeOrder_error : `, error.message || error);
      }
      return "error";
    }
  },

  orderStatus: async (reqData) => {
    try {
      const apiKey = reqData.apiKey;
      const apiSecret = reqData.apiSecret;
      const symbol = convertPairForExchange(reqData.pair);
      const orderId = reqData.orderId.toString();

      const body = {
        category: "spot",
        symbol,
        orderId,
      };

      const { url, headers, rawJsonBody } = makeV3POST(
        "/api/v3/order/user/his/detail",
        body,
        apiKey,
        apiSecret
      );
      const config = {
        url,
        headers,
        data: rawJsonBody,
      };
      const responseData = await axiosHelper.makePOSTHeaderRequest(config);
      return responseData.data;
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_orderStatus_error : `, error.response.data);
      } else {
        logger.error(`lbank_orderStatus_error : `, error.message || error);
      }
      return "error";
    }
  },

  cancelOrder: async (reqData) => {
    try {
      const apiKey = reqData.apiKey;
      const apiSecret = reqData.apiSecret;
      const symbol = convertPairForExchange(reqData.pair);
      const orderId = reqData.orderId.toString();

      const body = {
        category: "spot",
        symbol,
        orderId,
        orderFilter: "Order",
      };

      const { url, headers, rawJsonBody } = makeV3POST(
        "/api/v3/order/cancel",
        body,
        apiKey,
        apiSecret
      );
      const config = {
        url,
        headers,
        data: rawJsonBody,
      };
      const responseData = await axiosHelper.makePOSTHeaderRequest(config);
      return responseData.data;
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_cancelOrder_error : `, error.response.data);
      } else {
        logger.error(`lbank_cancelOrder_error : `, error.message || error);
      }
      return "error";
    }
  },

  walletBalance: async (reqData) => {
    try {
      const apiKey = reqData.apiKey;
      const apiSecret = reqData.apiSecret;

      const { url, headers } = makeV3GET(
        "/api/v3/account/wallet-balance",
        { category: "spot" },
        apiKey,
        apiSecret
      );
      const config = {
        url,
        headers,
      };
      const responseData = await axiosHelper.makeGETHeaderRequest(config);
      return responseData.data;
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_walletBalance_error : `, error.response.data);
      } else {
        logger.error(`lbank_walletBalance_error : `, error.message || error);
      }
      return "error";
    }
  },

  ticker24Hr: async (pair) => {
    try {
      const body = {
        category: "spot",
        symbols: [convertPairForExchange(pair)],
      };
      const { url, headers, rawJsonBody } = makeV3PublicPOST(
        "/api/v3/market/tickers",
        body
      );
      const config = {
        url,
        headers,
        data: rawJsonBody,
      };
      const tickerResponse = await axiosHelper.makePOSTHeaderRequest(config);
      return tickerResponse.data;
    } catch (error) {
      if (error.response) {
        logger.error(`lbank_ticker24Hr_error : `, error.response.data);
      } else {
        logger.error(`lbank_ticker24Hr_error : `, error.message || error);
      }
      return { data: { list: [] } };
    }
  },
};

function convertPairForExchange(pair) {
  return pair.replace("-", "_").toLowerCase();
}
