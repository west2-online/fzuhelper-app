#pragma once

#include <cstddef>
#include <cstdint>

namespace fzu {
template <std::size_t Size>
struct DecodedString {
    char bytes[Size]{};
    const char* get() const { return bytes; }
};

template <std::size_t Size, std::uint32_t Seed>
class EncodedString {
    unsigned char bytes_[Size]{};
    static constexpr unsigned char mask(std::size_t index) {
        std::uint32_t value = Seed + static_cast<std::uint32_t>(index) * 0x9e3779b9u;
        value ^= value >> 16;
        value *= 0x85ebca6bu;
        value ^= value >> 13;
        return static_cast<unsigned char>(value | 1u);
    }

public:
    constexpr explicit EncodedString(const char (&text)[Size]) {
        for (std::size_t i = 0; i < Size; ++i) bytes_[i] = static_cast<unsigned char>(text[i]) ^ mask(i);
    }
    DecodedString<Size> decode() const {
        DecodedString<Size> result;
        // 禁止编译优化，确保运行时解码字符串
        const volatile unsigned char* source = bytes_;
        for (std::size_t i = 0; i < Size; ++i) result.bytes[i] = static_cast<char>(source[i] ^ mask(i));
        return result;
    }
};

template <std::uint32_t Seed, std::size_t Size>
constexpr auto encode(const char (&text)[Size]) {
    return EncodedString<Size, Seed>(text);
}
}  // namespace fzu

// The literal is consumed by constant evaluation; only encoded bytes are stored.
#define FZU_TEXT(text) ([] { \
    static constexpr auto encoded = fzu::encode<kFlowKey ^ (__LINE__ * 0x45d9f3bu)>(text); \
    return encoded.decode(); \
}())
