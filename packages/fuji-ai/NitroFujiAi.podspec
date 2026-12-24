require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# The recipe assistant's language model: a Swift Hybrid Object over Apple's
# Foundation Models (iOS 26+, Apple Intelligence). FoundationModels is weak-linked
# so the app still runs on older iOS, where the module reports "unsupported".
# The Android side (android/) implements the same spec on Gemini Nano.
Pod::Spec.new do |s|
  s.name         = "NitroFujiAi"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/angelo-hub/fuji-recipe-sync"
  s.license      = package["license"]
  s.authors      = "Fuji Recipe Sync contributors"

  s.platforms    = { :ios => 16.0 }
  s.source       = { :git => "https://github.com/angelo-hub/fuji-recipe-sync.git", :tag => "#{s.version}" }

  s.source_files = [
    "ios/**/*.{swift}",
  ]
  s.weak_frameworks = "FoundationModels"

  s.pod_target_xcconfig = {
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "DEFINES_MODULE" => "YES",
    "SWIFT_OBJC_INTEROP_MODE" => "objcxx",
  }

  load 'nitrogen/generated/ios/NitroFujiAi+autolinking.rb'
  add_nitrogen_files(s)

  s.dependency 'React-jsi'
  s.dependency 'React-callinvoker'
  install_modules_dependencies(s)
end
