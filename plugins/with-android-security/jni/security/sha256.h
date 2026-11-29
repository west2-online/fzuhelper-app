#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <span>

namespace fzu {
std::array<std::uint8_t, 32> sha256(std::span<const std::uint8_t> input);
}
