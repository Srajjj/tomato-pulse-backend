// Intelligent Order Dispatch Service

export function calculateETA(distanceKm) {
  const averageSpeed = 25; // km per hour
    const preparationTime = 10; // minutes

      const travelTime = (distanceKm / averageSpeed) * 60;

        return Math.ceil(preparationTime + travelTime);
        }

        export function assignDeliveryPartner(order) {
          const distanceKm = 5; // Temporary default distance

            return {
                orderId: order.id,
                    deliveryPartner: "Rider-001",
                        distanceKm,
                            estimatedTime: calculateETA(distanceKm),
                                status: "assigned",
                                  };
                                  }