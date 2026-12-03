package com.ezkey.seller.web;

import static com.ezkey.seller.web.RouteErrors.orServerError;

import com.ezkey.seller.auth.SellerUser;
import com.ezkey.seller.dto.FulfillOrderRequest;
import com.ezkey.seller.security.SellerAuditLogger;
import com.ezkey.seller.service.SellerOrderService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Ports of {@code app/api/seller/orders/route.ts} and {@code orders/[id]/deliver/route.ts}. */
@RestController
@RequestMapping("/api/seller/orders")
public class SellerOrderController {

  private final SellerOrderService orders;
  private final SellerAuditLogger audit;

  public SellerOrderController(SellerOrderService orders, SellerAuditLogger audit) {
    this.orders = orders;
    this.audit = audit;
  }

  @GetMapping
  public Map<String, Object> list(
      SellerUser seller, @RequestParam(value = "status", required = false) String status) {
    List<Map<String, Object>> result =
        orServerError("Failed to fetch orders", () -> orders.list(seller.id(), status));
    return SellerListingController.ok("orders", result);
  }

  @PostMapping("/{id}/deliver")
  public Map<String, Object> deliver(
      SellerUser seller,
      @PathVariable String id,
      @Valid @RequestBody FulfillOrderRequest body,
      HttpServletRequest request) {
    Map<String, Object> order =
        orServerError("Failed to fulfill order",
            () -> orders.deliver(seller, id, body.keys(), body.deliveryNote()));
    audit.record(seller, "order.delivered", "order", id,
        Map.of("keys", body.keys().size()), request);

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("success", true);
    out.put("message",
        "Order " + order.get("order_number") + " successfully fulfilled and delivered");
    out.put("order", order);
    return out;
  }
}
