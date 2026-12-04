from math import cos, hypot, radians


RENTAL_RADIUS_M = 100
ROUTE_RADIUS_M = 50
METERS_PER_LATITUDE = 111_195


class InvalidVisitPath(ValueError):
    pass


class VisitFootprint:
    def __init__(self, latitude, longitude, path):
        self.latitude = latitude
        self.longitude = longitude
        self.meters_per_longitude = METERS_PER_LATITUDE * cos(radians(latitude))
        points = [self.project(lat, lon) for lat, lon in path]
        length = sum(hypot(x2 - x1, y2 - y1) for (x1, y1), (x2, y2) in zip(points, points[1:]))
        if (hypot(*points[-1]) > RENTAL_RADIUS_M or any(hypot(*point) > 4_000 for point in points)
                or length > 6_000):
            raise InvalidVisitPath
        self.segments = [
            (x1, y1, x2 - x1, y2 - y1, (x2 - x1)**2 + (y2 - y1)**2)
            for (x1, y1), (x2, y2) in zip(points, points[1:])
        ]
        xs, ys = zip(*points)
        # Keep the rental circle even when the routing engine snaps the destination to another point.
        self.bounds = {
            "south": latitude + min(-RENTAL_RADIUS_M, min(ys) - ROUTE_RADIUS_M) / METERS_PER_LATITUDE,
            "north": latitude + max(RENTAL_RADIUS_M, max(ys) + ROUTE_RADIUS_M) / METERS_PER_LATITUDE,
            "west": longitude + min(-RENTAL_RADIUS_M, min(xs) - ROUTE_RADIUS_M) / self.meters_per_longitude,
            "east": longitude + max(RENTAL_RADIUS_M, max(xs) + ROUTE_RADIUS_M) / self.meters_per_longitude,
        }

    def project(self, latitude, longitude):
        return ((longitude - self.longitude) * self.meters_per_longitude,
                (latitude - self.latitude) * METERS_PER_LATITUDE)

    def distances(self, latitude, longitude):
        x, y = self.project(latitude, longitude)
        best = float("inf")
        for start_x, start_y, dx, dy, length_sq in self.segments:
            fraction = ((x - start_x) * dx + (y - start_y) * dy) / length_sq if length_sq else 0
            along = min(1, max(0, fraction))
            best = min(best, (x - start_x - along * dx)**2 + (y - start_y - along * dy)**2)
        return hypot(x, y), best**.5
