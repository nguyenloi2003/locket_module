/* Temporarily disabled while checking whether this request rule affects config persistence.
(function () {
    if (typeof $request === "undefined" || !$request ||
        !/^https:\/\/firebaseremoteconfig\.googleapis\.com\/v1\/projects\/locket-4252a\//.test($request.url || "")) {
        return $done({});
    }

    var headers = {};
    Object.keys($request.headers || {}).forEach(function (name) {
        var lowerName = name.toLowerCase();
        if (lowerName !== "if-none-match" && lowerName !== "if-modified-since" &&
            lowerName !== "x-goog-if-none-match") {
            headers[name] = $request.headers[name];
        }
    });
    $done({ headers: headers });
})();
*/

// Pass requests through unchanged if this script is accidentally invoked.
$done({});
