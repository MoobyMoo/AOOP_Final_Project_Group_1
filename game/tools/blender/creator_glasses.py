"""Creator eyewear. Dimensions use the monkey's face projection before conversion to sk_face space."""
import math

from mathutils import Vector

from bv_common import M, frame_at, loft, tube


class Frames:
    def __init__(self, face, origin, eye_x, eye_z, around_head):
        self.face = face
        self.origin = origin
        self.x = eye_x
        self.z = eye_z
        self.around_head = around_head

    def pieces(self, frame, lens):
        return [(frame.move(-self.origin), 0, None), (lens.move(-self.origin), 0, None, True)]

    def point(self, x, z, lift):
        point, normal = self.face.at(x, self.z + z)
        return point + normal * lift

    def arms(self, hinge, radius):
        # Keep the hinge on the outside of the face: a direct chord to the ear cuts into the cheek.
        path = [hinge] + self.around_head(hinge.z, 0.020, 6, 0.81, 1.78)
        return tube(path, [radius] * len(path), 5, "hat").both()

    def round(self):
        # A circular lens in the eye's tangent plane stays circular even where the cheek turns away.
        origin, u, v, normal = frame_at(self.face, self.x, self.z)
        centre = origin + normal * 0.040 + v * 0.029
        outward = [u * math.cos(i * math.tau / 20) + v * math.sin(i * math.tau / 20) for i in range(20)]

        def rim(radius, height):
            return [centre + ray * radius + normal * height for ray in outward]

        shell = loft([rim(0.093, -0.006), rim(0.107, -0.003), rim(0.109, 0.005), rim(0.094, 0.012)], "hat")
        lens = loft([rim(0.094, 0.012)], "lens", cap1=centre + normal * 0.018).flip()
        # loft with one ring gives the bottom winding for its fan.
        inner = centre - u * 0.101
        arch = [Vector((-inner.x, inner.y, inner.z)), self.point(-0.036, 0.045, 0.044),
                self.point(0, 0.051, 0.044), self.point(0.036, 0.045, 0.044), inner]
        frame = shell.both().add(tube(arch, [0.007] * 5, 5, "hat"))
        frame.add(self.arms(centre + u * 0.102, 0.008))
        return self.pieces(frame, lens.both())

    def wide(self):
        # A single swept shield with a cutaway above the nose and tapered wings at the hinges.
        profile = [(0, 0.077, -0.026), (0.019, 0.078, -0.029), (0.039, 0.079, -0.040),
                   (0.061, 0.080, -0.059), (0.084, 0.082, -0.078), (0.105, 0.083, -0.089),
                   (0.13, 0.084, -0.096), (0.20, 0.086, -0.085), (0.27, 0.082, -0.059),
                   (0.33, 0.068, -0.022), (0.36, 0.053, 0.012)]
        columns = [(-x, hi, lo) for x, hi, lo in reversed(profile[1:])] + profile
        rails = []
        for x, hi, lo in columns:
            brow = self.point(x, hi + 0.010, 0.064)
            foot = self.point(x, lo, 0.053)
            rail = [foot, self.point(x, lo + 0.012, 0.065), self.point(x, (hi + lo) / 2, 0.072),
                    self.point(x, hi - min(0.029, (hi - lo) * 0.36), 0.071), brow, self.point(x, hi + 0.006, 0.014),
                    self.point(x, lo + 0.003, 0.033)]
            rails.append(rail)

        # Shear the lens grid across the bridge. The reflection stays visible from either camera side.
        from bisect import bisect_right
        xs = [row[0] for row in columns]
        grid = [rail.copy() for rail in rails]
        for row, x in enumerate(xs):
            influence = max(0, 1 - abs(x + 0.05) / 0.16)
            for k, shift in ((1, -0.023), (2, 0.002), (3, 0.042)):
                sample = x + influence * shift
                j = min(len(xs) - 2, max(0, bisect_right(xs, sample) - 1))
                rails[row][k] = grid[j][k].lerp(grid[j + 1][k], (sample - xs[j]) / (xs[j + 1] - xs[j]))
        reflection = xs.index(-0.061)

        # Panel boundaries share coordinates so the assembly welds into one continuous shell.
        frame, lens = M(), M()
        for column, (left, right) in enumerate(zip(rails, rails[1:])):
            for k in range(len(left)):
                j = (k + 1) % len(left)
                panel = M()
                panel.v = [left[k], right[k], right[j], left[j]]
                panel.f = [(0, 1, 2, 3)]
                glazed = k in (1, 2)
                tint = "glass" if column == reflection else "lens"
                (lens if glazed else frame).add(panel.reg(tint if glazed else "hat"))
        for end in (rails[0], rails[-1]):
            cap = M()
            cap.v = end + [sum(end, Vector()) / len(end)]
            cap.f = [(i, (i + 1) % len(end), len(end)) for i in range(len(end))]
            if end is rails[-1]:
                cap.flip()
            frame.add(cap.reg("hat"))
        hinge = (rails[-1][4] + rails[-1][6]) / 2
        path = [hinge] + self.around_head(hinge.z, 0.023, 5, 1.05, 1.8)
        frame.add(tube(path, [0.022, 0.024, 0.022, 0.018, 0.014, 0.011, 0.010], 6, "hat").both())
        return self.pieces(frame, lens)

    def halfrim(self):
        # A low reading lens with an exposed bevel. Only the arched upper edge has an acetate rim.
        origin, u, v, normal = frame_at(self.face, self.x, self.z)
        centre = origin + normal * 0.057 + v * 0.018
        outline = [(-0.112, 0.032)]
        # Both quarter ellipses meet the lower edge on a horizontal tangent.
        for cx, start in ((-0.061, math.pi), (0.063, 1.5 * math.pi)):
            for step in range(5):
                angle = start + step * math.pi / 8
                outline.append((cx + 0.055 * math.cos(angle), -0.010 + 0.054 * math.sin(angle)))
        outline.extend([(0.122, 0.040), (0.081, 0.049), (0, 0.052), (-0.070, 0.046)])

        def glass(scale, depth):
            return [centre + scale * (u * x * 1.10 + v * z * 1.44) + normal * depth for x, z in outline]

        # The game uses opaque vertex colours. Leave the optical centre clear and tint the bevel.
        lens = loft([glass(0.77, 0.003), glass(0.96, 0.008), glass(1, -0.003),
                     glass(0.77, 0.003)], "glass").flip()
        rims = []
        for x, z, thickness in [(-0.111, 0.014, 0.009), (-0.114, 0.038, 0.015), (-0.081, 0.048, 0.020),
                                 (0, 0.052, 0.025), (0.076, 0.050, 0.027), (0.120, 0.044, 0.023),
                                 (0.124, 0.013, 0.009)]:
            thickness *= 1.44
            p = centre + u * x * 1.12 + v * z * 1.44
            rims.append([p - v * thickness + normal * 0.007, p - v * thickness * 0.7 + normal * 0.016,
                         p + v * thickness * 0.55 + normal * 0.013, p + v * thickness * 0.72 - normal * 0.009,
                         p - v * thickness - normal * 0.008])
        cap = loft(rims, "hat", cap0=sum(rims[0], Vector()) / 5, cap1=sum(rims[-1], Vector()) / 5)
        pin = centre - u * 0.125 + v * 0.039
        arch = [Vector((-pin.x, pin.y, pin.z)), self.point(-0.028, 0.030, 0.050),
                self.point(0, 0.033, 0.052), self.point(0.028, 0.030, 0.050), pin]
        frame = cap.both().add(tube(arch, [0.009] * 5, 5, "hat"))
        frame.add(self.arms(centre + u * 0.133 + v * 0.051, 0.012))
        return self.pieces(frame, lens.both())
