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
        centre = origin + normal * 0.049
        outward = [u * math.cos(i * math.tau / 20) + v * math.sin(i * math.tau / 20) for i in range(20)]

        def rim(radius, height):
            return [centre + ray * radius + normal * height for ray in outward]

        shell = loft([rim(0.072, -0.004), rim(0.079, -0.002), rim(0.080, 0.003), rim(0.073, 0.008)], "hat")
        lens = loft([rim(0.073, 0.008)], "lens", cap1=centre + normal * 0.013).flip()
        # loft with one ring gives the bottom winding for its fan.
        inner = centre - u * 0.076
        arch = [Vector((-inner.x, inner.y, inner.z)), self.point(-0.039, 0.018, 0.051),
                self.point(0, 0.026, 0.050), self.point(0.039, 0.018, 0.051), inner]
        frame = shell.both().add(tube(arch, [0.007] * 5, 5, "hat"))
        frame.add(self.arms(centre + u * 0.077, 0.008))
        return self.pieces(frame, lens.both())
